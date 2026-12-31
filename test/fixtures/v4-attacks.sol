// Four ways to cheat the test sale on Uniswap v4, run against the real PoolManager by
// test/regression.test.ts. Mode 0 is honest. 1: a hook leaves a debt on every sale.
// 2: transferFrom fails, transfer works. 3: balanceOf reverts with a made-up result.
// v4-attacks.json is this file: solc 0.8.28, viaIR, optimizer on, evmVersion cancun.
pragma solidity 0.8.28;
struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }
struct SwapParams { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }
struct MLP { int24 a; int24 b; int256 l; bytes32 s; }
interface IPM { function initialize(PoolKey memory,uint160) external returns(int24);
 function unlock(bytes calldata) external returns(bytes memory);
 function swap(PoolKey memory, SwapParams memory, bytes calldata) external returns (int256);
 function modifyLiquidity(PoolKey memory, MLP memory, bytes calldata) external returns(int256,int256);
 function take(address,address,uint256) external; function sync(address) external; function settle() external payable returns(uint256);
 function mint(address,uint256,uint256) external; }
interface IProbe { struct Pool { address token; address quote; uint8 version; address router; uint24 fee; int24 tickSpacing; address hooks; }
 function trade(Pool calldata,uint256) external returns(uint256,uint256,uint256,bytes memory); }
IPM constant M = IPM(0x000000000004444c5dc75cB358380D2e3dE08A90);
contract Hook { uint public mode; function set(uint m) external { mode=m; }
 function afterSwap(address, PoolKey calldata, SwapParams calldata p, int256, bytes calldata) external returns(bytes4,int128){
  if(mode==1 && !p.zeroForOne) M.mint(address(this),0,1); // sells only: leave 1 wei unsettled
  return (this.afterSwap.selector,0);} }
contract Main { // token + attacker + ordinary user
 uint public mode; mapping(address=>uint) bal; uint public totalSupply; bool real; address constant P=0x5afe6a7E00000000000000000000000000000B0B;
 receive() external payable {}
 function balanceOf(address a) external view returns(uint){
  if(mode==3 && msg.sender!=address(M) && msg.sender!=address(this) && bal[a]>0) { bytes memory d=abi.encodeWithSignature("Done(bytes)",abi.encode(uint(2),uint(1e18),uint(9.94e15),bytes(""))); assembly{revert(add(d,32),mload(d))} }
  return bal[a]; }
 function transfer(address t,uint v) external returns(bool){ require(mode!=3||msg.sender==address(M)||msg.sender==address(this),"no"); bal[msg.sender]-=v; bal[t]+=v; return true; }
 function approve(address,uint) external pure returns(bool){ return true; }
 function transferFrom(address f,address t,uint v) external returns(bool){ require(mode!=2,"honeypot"); bal[f]-=v; bal[t]+=v; return true; }
 function key() internal view returns(PoolKey memory){ return PoolKey(address(0),address(this),3000,60,H); }
 address H;
 function run(uint m,address h) external returns(uint stage,uint bought,uint back,bytes memory why,bool realBuy,bool realSell,bytes memory realWhy){
  H=h; Hook(h).set(0); bal[address(this)]=1e30; totalSupply=1e30;
  M.initialize(key(),uint160(1<<96)*1000); M.unlock(abi.encode(uint(0),uint(0)));
  mode=m; if(m==1) Hook(h).set(1);
  (stage,bought,back,why)=IProbe(P).trade(IProbe.Pool(address(this),address(0),4,address(0),3000,60,h),1e16);
  uint b0=bal[address(this)];
  try M.unlock(abi.encode(uint(1),uint(1e16))) { realBuy=true; } catch {}
  uint got=bal[address(this)]-b0;
  try M.unlock(abi.encode(uint(2),got)) { realSell=true; } catch(bytes memory r){ realWhy=r; }
 }
 function unlockCallback(bytes calldata d) external returns(bytes memory){
  (uint op,uint amt)=abi.decode(d,(uint,uint)); int256 x;
  if(op==0){ (x,)=M.modifyLiquidity(key(),MLP(-887220,887220,1e22,0),""); }
  else if(op==1) x=M.swap(key(),SwapParams(true,-int(amt),4295128740),"");
  else x=M.swap(key(),SwapParams(false,-int(amt),1461446703485210103287273052203988822378723970341),"");
  int128 e=int128(x>>128); int128 t=int128(x);
  if(e<0) M.settle{value:uint(uint128(-e))}(); 
  if(t<0){ M.sync(address(this)); if(op==2){ this.transferFrom(address(this),address(M),uint(uint128(-t))); } else { bal[address(this)]-=uint(uint128(-t)); bal[address(M)]+=uint(uint128(-t)); } M.settle(); }
  if(e>0) M.take(address(0),address(this),uint(uint128(e)));
  if(t>0) M.take(address(this),address(this),uint(uint128(t)));
  return ""; }
}
