// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

// Never deployed. The node is asked, inside a read-only eth_call, to pretend this
// code and some ETH sit at an empty address, buy the token there and sell it again.
// The bytecode in trade-probe.ts is this file, solc 0.8.28, optimizer 200 runs,
// evmVersion paris, no metadata hash.

interface IERC20 {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external;
}
interface IV2 {
    function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256, address[] calldata, address, uint256) external payable;
    function swapExactTokensForETHSupportingFeeOnTransferTokens(uint256, uint256, address[] calldata, address, uint256) external;
}
interface IV3 {
    struct P { address tokenIn; address tokenOut; uint24 fee; address recipient; uint256 deadline; uint256 amountIn; uint256 amountOutMinimum; uint160 sqrtPriceLimitX96; }
    function exactInputSingle(P calldata) external payable returns (uint256);
}

contract TradeProbe {
    receive() external payable {}

    // bought: tokens received. back: wei returned by the sale. stage: 0 buy failed, 1 sale failed, 2 both went through.
    function run(address token, address weth, address router, uint24 fee, uint256 amount)
        external returns (uint256 stage, uint256 bought, uint256 back, bytes memory reason)
    {
        try this.buy{value: amount}(token, weth, router, fee) {} catch (bytes memory r) { return (0, 0, 0, r); }
        bought = IERC20(token).balanceOf(address(this));
        if (bought == 0) return (0, 0, 0, "");
        uint256 before = _value(weth);
        try this.sell(token, weth, router, fee, bought) {} catch (bytes memory r) { return (1, bought, 0, r); }
        back = _value(weth) - before;
        stage = back == 0 ? 1 : 2;
    }

    function _value(address weth) private view returns (uint256) {
        return address(this).balance + IERC20(weth).balanceOf(address(this));
    }

    function buy(address token, address weth, address router, uint24 fee) external payable {
        if (fee == 0) {
            address[] memory path = new address[](2);
            path[0] = weth; path[1] = token;
            IV2(router).swapExactETHForTokensSupportingFeeOnTransferTokens{value: msg.value}(0, path, address(this), type(uint256).max);
        } else {
            IV3(router).exactInputSingle{value: msg.value}(IV3.P(weth, token, fee, address(this), type(uint256).max, msg.value, 0, 0));
        }
    }

    function sell(address token, address weth, address router, uint24 fee, uint256 amount) external {
        IERC20(token).approve(router, amount);
        if (fee == 0) {
            address[] memory path = new address[](2);
            path[0] = token; path[1] = weth;
            IV2(router).swapExactTokensForETHSupportingFeeOnTransferTokens(amount, 0, path, address(this), type(uint256).max);
        } else {
            IV3(router).exactInputSingle(IV3.P(token, weth, fee, address(this), type(uint256).max, amount, 0, 0));
        }
    }
}
