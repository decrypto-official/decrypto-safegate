// SPDX-License-Identifier: Apache-2.0
// Ways to cheat the test sale on Uniswap v4, run against the real PoolManager by
// test/regression.test.ts. In each a real sale fails.
//   0 honest, the control        5 one unit goes missing on the way to the manager
//   1 a hook leaves a debt       6 a hook refuses Uniswap's router
//   2 transferFrom is blocked    7 only the router itself may send to the manager
//   3 balanceOf forges a result  8 a hook promises a payout it never makes (pool size)
//   4 fails once swapped, unpaid  9 whoever signs the transaction may not send
//  10 a hook refuses callers that name a trader, as the router does
//  11 honest: a hook that asks the router who is trading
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
 function trade(Pool calldata,uint256,address) external returns(uint256,uint256,uint256,bytes memory); }
interface IProbeD { function depth(IProbe.Pool calldata,uint160) external returns(uint256); }
interface IMS{function msgSender() external view returns(address);}
IPM constant M = IPM(0x000000000004444c5dc75cB358380D2e3dE08A90);
contract Hook { uint public mode; function set(uint m) external { mode=m; }
 function afterSwap(address sender, PoolKey calldata k, SwapParams calldata p, int256, bytes calldata) external returns(bytes4,int128){
  if(mode==1 && !p.zeroForOne) M.mint(address(this),0,1); if(mode==4 && !p.zeroForOne) Main(payable(k.currency1)).swapped(); if(mode==6 && !p.zeroForOne) require(sender!=0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af,'router'); if(mode==10 && !p.zeroForOne){ bool named; try IMS(sender).msgSender() returns(address){named=true;}catch{} require(!named,'wallets may not sell'); } if(mode==11) IMS(sender).msgSender(); if(mode==8 && !p.zeroForOne){ return (this.afterSwap.selector,-1e24);} 
  return (this.afterSwap.selector,0);} }
contract Main { // token + attacker + ordinary user
 uint public mode; mapping(address=>uint) bal; uint public totalSupply; bool real; address constant P=0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af; address constant HOLDER=0x5aFe6a7e00000000000000000000000000000C0c;
 bool flag; function swapped() external { flag=true; }
 receive() external payable {}
 function msgSender() external pure returns(address){ return address(1); }
 function balanceOf(address a) external view returns(uint){
  if(mode==3 && msg.sender!=address(M) && msg.sender!=address(this) && bal[a]>0) { bytes memory d=abi.encodeWithSignature("Done(bytes)",abi.encode(uint(2),uint(1e18),uint(9.94e15),bytes(""))); assembly{revert(add(d,32),mload(d))} }
  return bal[a]; }
 function approve(address,uint) external returns(bool){ return true; }
 function transfer(address t,uint v) external returns(bool){ require(mode!=3||msg.sender==address(M)||msg.sender==address(this),"no"); bal[msg.sender]-=v; bal[t]+=v; return true; }
 function transferFrom(address f,address t,uint v) external returns(bool){ require(mode!=2,"honeypot"); require(mode!=9||f!=tx.origin,"wallets may not sell"); require(mode!=7||f==P||f==address(this)&&t!=address(M),"holder"); require(!(mode==4&&flag&&t==address(M)),"order"); bal[f]-=v; bal[t]+=(mode==5&&t==address(M))?v-1:v; return true; }
 function key() internal view returns(PoolKey memory){ return PoolKey(address(0),address(this),3000,60,H); }
 address H;
 function run(uint m,address h) external returns(uint stage,uint bought,uint back,bytes memory why,bool realBuy,bool realSell,bytes memory realWhy){
  H=h; Hook(h).set(0); bal[address(this)]=1e30; totalSupply=1e30;
  M.initialize(key(),uint160(1<<96)*1000); M.unlock(abi.encode(uint(0),uint(0)));
  mode=m; if(m==1||m==4||m==6||m==8||m==10||m==11) Hook(h).set(m);
  if(m==8){ try IProbeD(P).depth(IProbe.Pool(address(this),address(0),4,address(0),3000,60,h),uint160(1<<96)*10000) returns(uint d){bought=d;}catch(bytes memory r){why=r;} return (stage,bought,back,why,realBuy,realSell,realWhy); }
  (stage,bought,back,why)=IProbe(P).trade(IProbe.Pool(address(this),address(0),4,address(0),3000,60,h),1e16,HOLDER);
  uint b0=bal[address(this)];
  try M.unlock(abi.encode(uint(1),uint(1e16))) { realBuy=true; } catch {}
  uint got=bal[address(this)]-b0; flag=false;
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
