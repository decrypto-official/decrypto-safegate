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
// evmVersion cancun, metadata bytecodeHash none and appendCBOR false.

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
    function exttload(bytes32 slot) external view returns (bytes32);
}
interface IPermit2 {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
    function transferFrom(address from, address to, uint160 amount, address token) external;
}
interface IV2Tokens {
    function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256, uint256, address[] calldata, address, uint256) external;
}

contract UnlockProbe {
    IPoolManager constant MANAGER = IPoolManager(0x000000000004444c5dc75cB358380D2e3dE08A90);
    // A v4 trade here copies a real one step by step, because a token or a hook can
    // tell any difference and fail only the real one: this code sits at the address
    // of Uniswap's router, the tokens are with someone else, the sale swaps first and
    // pays second, and it pays through this.
    IPermit2 constant PERMIT2 = IPermit2(0x000000000022D473030F116dDEE9F6B43aC78BA3);
    // Where the manager counts open debts: keccak256("NonzeroDeltaCount") - 1.
    bytes32 constant OPEN_DEBTS = 0x7d4b3164c6e45b97e7d87b7125a44c5828d005af88f9d751cfd78729c5d99a0b;
    uint160 constant MIN_PRICE = 4295128740;
    uint160 constant MAX_PRICE = 1461446703485210103287273052203988822378723970341;

    struct Pool { address token; address quote; uint8 version; address router; uint24 fee; int24 tickSpacing; address hooks; }
    error Done(bytes result);

    // Who is trading. Uniswap's router answers this, and hooks ask it.
    address public transient msgSender;

    // Buys and sells back. stage: 0 buy failed, 1 sale failed, 2 both went through.
    // bought: tokens received. back: quote returned by the sale. amount: quote spent.
    // holder: who owns the tokens in between, on v4. This same code must be there.
    function trade(Pool calldata pool, uint256 amount, address holder) external returns (uint256 stage, uint256 bought, uint256 back, bytes memory reason) {
        msgSender = holder;
        return abi.decode(_unlock(abi.encode(pool, amount, uint160(0), holder)), (uint256, uint256, uint256, bytes));
    }

    // What a v4 pool pays out for selling into it until the price reaches limit. A v4
    // pool shares one contract with every other, so its balance cannot be looked up.
    function depth(Pool calldata pool, uint160 limit) external returns (uint256) {
        msgSender = msg.sender;
        return abi.decode(_unlock(abi.encode(pool, uint256(0), limit, address(0))), (uint256));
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
        (Pool memory pool, uint256 amount, uint160 limit, address holder) = abi.decode(data, (Pool, uint256, uint160, address));
        // Nothing below may call the token or a hook outside a try: whatever they
        // revert with would be passed up, and could pose as our own result.
        if (limit != 0) {
            try this.measure(pool, limit) returns (uint256 paid) { revert Done(abi.encode(paid)); }
            catch { revert("not measured"); }
        }

        if (pool.version != 4) MANAGER.take(pool.quote, address(this), amount);
        uint256 bought;
        try this.enter(pool, amount, holder) returns (uint256 got) { bought = got; } catch (bytes memory r) { revert Done(abi.encode(0, 0, 0, r)); }
        if (bought == 0) revert Done(abi.encode(0, 0, 0, bytes("")));
        try this.leave(pool, bought, holder) returns (uint256 back) {
            revert Done(abi.encode(back == 0 ? 1 : 2, bought, back, bytes("")));
        } catch (bytes memory r) { revert Done(abi.encode(1, bought, 0, r)); }
    }

    // Sells `amount` of one side; returns what we owe of it and how much of the other came out.
    function _swap(Pool memory pool, bool zeroForOne, int256 amount, uint160 limit) private returns (uint256 owed, uint256 out) {
        (address a, address b) = pool.token < pool.quote ? (pool.token, pool.quote) : (pool.quote, pool.token);
        int256 delta = MANAGER.swap(PoolKey(a, b, pool.fee, pool.tickSpacing, pool.hooks), SwapParams(zeroForOne, -amount, limit), "");
        (int128 paid, int128 got) = (int128(delta >> 128), int128(delta));
        if (!zeroForOne) (paid, got) = (got, paid);
        owed = paid < 0 ? uint256(-int256(paid)) : 0;
        out = got > 0 ? uint256(int256(got)) : 0;
    }

    // A real trade fails if anyone still owes the manager at the end. We revert before
    // that point, so ask: only our own two balances may be open, never a hook's.
    function _noForeignDebt(Pool calldata pool) private view {
        uint256 ours = (_open(pool.token) ? 1 : 0) + (_open(pool.quote) ? 1 : 0);
        require(uint256(MANAGER.exttload(OPEN_DEBTS)) == ours, "The pool leaves a debt unpaid");
    }

    function _open(address currency) private view returns (bool) {
        return MANAGER.exttload(keccak256(abi.encode(address(this), currency))) != 0;
    }

    function measure(Pool calldata pool, uint160 limit) external returns (uint256 paid) {
        (, paid) = _swap(pool, pool.token < pool.quote, int256(type(int128).max), limit);
        _noForeignDebt(pool);
    }

    function enter(Pool calldata pool, uint256 amount, address holder) external returns (uint256) {
        if (pool.version == 4) {
            bool up = pool.quote < pool.token;
            (, uint256 out) = _swap(pool, up, int256(amount), up ? MIN_PRICE : MAX_PRICE);
            MANAGER.take(pool.token, holder, out);
        } else {
            holder = address(this);
            _route(pool, pool.quote, pool.token, amount);
        }
        _noForeignDebt(pool);
        return IERC20(pool.token).balanceOf(holder);
    }

    // Called on the holder: lets the caller spend its tokens, as a seller does once.
    function allow(address token) external {
        _call(token, abi.encodeWithSignature("approve(address,uint256)", PERMIT2, type(uint256).max));
        PERMIT2.approve(token, msg.sender, type(uint160).max, type(uint48).max);
    }

    function leave(Pool calldata pool, uint256 amount, address holder) external returns (uint256 back) {
        if (pool.version == 4) {
            UnlockProbe(holder).allow(pool.token);
            bool up = pool.token < pool.quote;
            uint256 owed;
            (owed, back) = _swap(pool, up, int256(amount), up ? MIN_PRICE : MAX_PRICE);
            MANAGER.sync(pool.token);
            PERMIT2.transferFrom(holder, address(MANAGER), uint160(owed), pool.token);
            MANAGER.settle();
            require(!_open(pool.token), "The token arrived short");
        } else {
            uint256 before = IERC20(pool.quote).balanceOf(address(this));
            _route(pool, pool.token, pool.quote, amount);
            back = IERC20(pool.quote).balanceOf(address(this)) - before;
        }
        _noForeignDebt(pool);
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
