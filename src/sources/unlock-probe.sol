// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

// Never deployed. Like trade-probe.sol, the node is asked inside a read-only
// eth_call to pretend this code sits at an empty address.
//
// It works inside Uniswap v4's unlock, where anything may be borrowed until the end,
// and always ends by reverting, so nothing is ever owed and nothing happens. That
// reaches v4 pools, and v2 or v3 pools against a stablecoin, which the pretend ETH
// of trade-probe.sol cannot buy into. It needs v4, which exists since January 2025;
// trade-probe.sol still answers for older blocks.
//
// The bytecode in unlock-probe.ts is this file: solc 0.8.28, optimizer 200 runs,
// evmVersion cancun, no metadata hash.

interface IERC20 {
    function balanceOf(address) external view returns (uint256);
}
interface IV3 {
    struct P { address tokenIn; address tokenOut; uint24 fee; address recipient; uint256 deadline; uint256 amountIn; uint256 amountOutMinimum; uint160 sqrtPriceLimitX96; }
    function exactInputSingle(P calldata) external payable returns (uint256);
}

struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }
struct SwapParams { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }
interface IPoolManager {
    function unlock(bytes calldata) external returns (bytes memory);
    // Two int128 packed into one word, currency0 first. Positive is owed to the caller.
    function swap(PoolKey memory, SwapParams memory, bytes calldata) external returns (int256);
    function take(address currency, address to, uint256 amount) external;
    function sync(address currency) external;
    function settle() external payable returns (uint256);
}
interface IV2Tokens {
    function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256, uint256, address[] calldata, address, uint256) external;
}

contract UnlockProbe {
    IPoolManager constant MANAGER = IPoolManager(0x000000000004444c5dc75cB358380D2e3dE08A90);
    uint160 constant MIN_PRICE = 4295128740;
    uint160 constant MAX_PRICE = 1461446703485210103287273052203988822378723970341;

    struct Pool { address token; address quote; uint8 version; address router; uint24 fee; int24 tickSpacing; address hooks; }
    error Done(bytes result);

    // Buys and sells back. stage: 0 buy failed, 1 sale failed, 2 both went through.
    // bought: tokens received. back: quote returned by the sale. amount: quote spent.
    function trade(Pool calldata pool, uint256 amount) external returns (uint256 stage, uint256 bought, uint256 back, bytes memory reason) {
        return abi.decode(_unlock(abi.encode(pool, amount, uint160(0))), (uint256, uint256, uint256, bytes));
    }

    // What a v4 pool pays out for selling into it until the price reaches limit. A v4
    // pool shares one contract with every other, so its balance cannot be looked up.
    function depth(Pool calldata pool, uint160 limit) external returns (uint256) {
        return abi.decode(_unlock(abi.encode(pool, uint256(0), limit)), (uint256));
    }

    function _unlock(bytes memory data) private returns (bytes memory result) {
        try MANAGER.unlock(data) { revert("not reached"); } catch (bytes memory r) {
            require(bytes4(r) == Done.selector, "unlock failed");
            assembly { r := add(r, 4) }
            result = abi.decode(_tail(r), (bytes));
        }
    }

    // r points 4 bytes into the revert data; give it its own length word back.
    function _tail(bytes memory r) private pure returns (bytes memory out) {
        uint256 length;
        assembly { length := sub(mload(sub(r, 4)), 4) }
        out = new bytes(length);
        assembly { mcopy(add(out, 32), add(r, 32), length) }
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (Pool memory pool, uint256 amount, uint160 limit) = abi.decode(data, (Pool, uint256, uint160));
        if (limit != 0) revert Done(abi.encode(_swap(pool, pool.token < pool.quote, int256(type(int128).max), limit)));

        if (pool.version != 4) MANAGER.take(pool.quote, address(this), amount);
        try this.enter(pool, amount) {} catch (bytes memory r) { revert Done(abi.encode(0, 0, 0, r)); }
        uint256 bought = IERC20(pool.token).balanceOf(address(this));
        if (bought == 0) revert Done(abi.encode(0, 0, 0, bytes("")));
        try this.leave(pool, bought) returns (uint256 back) {
            revert Done(abi.encode(back == 0 ? 1 : 2, bought, back, bytes("")));
        } catch (bytes memory r) { revert Done(abi.encode(1, bought, 0, r)); }
    }

    // Sells `amount` of one side; returns how much of the other side came out.
    function _swap(Pool memory pool, bool zeroForOne, int256 amount, uint160 limit) private returns (uint256) {
        (address a, address b) = pool.token < pool.quote ? (pool.token, pool.quote) : (pool.quote, pool.token);
        int256 delta = MANAGER.swap(PoolKey(a, b, pool.fee, pool.tickSpacing, pool.hooks), SwapParams(zeroForOne, -amount, limit), "");
        int128 out = zeroForOne ? int128(delta) : int128(delta >> 128);
        return out > 0 ? uint256(uint128(out)) : 0;
    }

    function enter(Pool calldata pool, uint256 amount) external {
        if (pool.version == 4) {
            bool up = pool.quote < pool.token;
            uint256 out = _swap(pool, up, int256(amount), up ? MIN_PRICE : MAX_PRICE);
            MANAGER.take(pool.token, address(this), out);
        } else {
            _route(pool, pool.quote, pool.token, amount);
        }
    }

    function leave(Pool calldata pool, uint256 amount) external returns (uint256) {
        if (pool.version == 4) {
            MANAGER.sync(pool.token);
            _call(pool.token, abi.encodeWithSignature("transfer(address,uint256)", address(MANAGER), amount));
            bool up = pool.token < pool.quote;
            return _swap(pool, up, int256(MANAGER.settle()), up ? MIN_PRICE : MAX_PRICE);
        }
        uint256 before = IERC20(pool.quote).balanceOf(address(this));
        _route(pool, pool.token, pool.quote, amount);
        return IERC20(pool.quote).balanceOf(address(this)) - before;
    }

    function _route(Pool calldata pool, address from, address to, uint256 amount) private {
        _call(from, abi.encodeWithSignature("approve(address,uint256)", pool.router, amount));
        if (pool.version == 2) {
            address[] memory path = new address[](2);
            path[0] = from; path[1] = to;
            IV2Tokens(pool.router).swapExactTokensForTokensSupportingFeeOnTransferTokens(amount, 0, path, address(this), type(uint256).max);
        } else {
            IV3(pool.router).exactInputSingle(IV3.P(from, to, pool.fee, address(this), type(uint256).max, amount, 0, 0));
        }
    }

    // Some tokens return nothing where the standard says bool. Pass their own error on.
    function _call(address target, bytes memory data) private {
        (bool ok, bytes memory r) = target.call(data);
        if (!ok) assembly { revert(add(r, 32), mload(r)) }
    }
}
