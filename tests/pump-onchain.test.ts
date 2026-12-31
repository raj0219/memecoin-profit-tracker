import { PublicKey, Keypair } from "@solana/web3.js";
import { findProgramAddress, b58decode, b58encode, isOnCurve } from "/home/claude/proj/app/memecoin-profit-tracker-main/src/lib/pump/codec";
import { decodeBondingCurve, decodePool, decodeFeeConfig, feeForMarketCap } from "/home/claude/proj/app/memecoin-profit-tracker-main/src/lib/pump/decode";
import { quoteBuy, quoteSell, quoteExit, maxExitForCost, marketCapLamports } from "/home/claude/proj/app/memecoin-profit-tracker-main/src/lib/pump/math";
import { PUMP_PROGRAM, PUMP_AMM_PROGRAM, PUMP_FEE_PROGRAM, FEE_CONFIG_SEED2, WSOL_MINT } from "/home/claude/proj/app/memecoin-profit-tracker-main/src/lib/pump/constants";
let fails=0; const ok=(c:boolean,m:string)=>{console.log((c?"PASS ":"FAIL ")+m); if(!c)fails++;};
(async()=>{
  // PDA parity with web3.js on 60 random mints, 3 seed shapes
  let bad=0;
  for(let i=0;i<60;i++){
    const mint=Keypair.generate().publicKey; const mb=mint.toBytes();
    const a=PublicKey.findProgramAddressSync([Buffer.from("bonding-curve"),mb],new PublicKey(PUMP_PROGRAM));
    const b=await findProgramAddress(["bonding-curve",mb],PUMP_PROGRAM);
    const c=PublicKey.findProgramAddressSync([Buffer.from("pool"),Buffer.from([0,0]),a[0].toBytes(),mb,new PublicKey(WSOL_MINT).toBytes()],new PublicKey(PUMP_AMM_PROGRAM));
    const d=await findProgramAddress(["pool",new Uint8Array([0,0]),a[0].toBytes(),mb,b58decode(WSOL_MINT)],PUMP_AMM_PROGRAM);
    if(a[0].toBase58()!==b.address||a[1]!==b.bump||c[0].toBase58()!==d.address) bad++;
    if(b58encode(mb)!==mint.toBase58()) bad++;
  }
  ok(bad===0,"PDA + base58 parity with @solana/web3.js (60 random mints)");
  ok(isOnCurve(Keypair.generate().publicKey.toBytes()),"isOnCurve true for real keypair");
  // fee config seed constants
  ok(Buffer.from(FEE_CONFIG_SEED2).equals(Buffer.from(b58decode(PUMP_PROGRAM))),"pump fee_config seed2 == pump program id bytes");
  const ammSeed=[12,20,222,252,130,94,198,118,148,37,8,24,187,101,64,101,244,41,141,49,86,213,113,180,212,248,9,12,24,233,168,99];
  ok(Buffer.from(ammSeed).equals(Buffer.from(b58decode(PUMP_AMM_PROGRAM))),"amm fee_config seed2 == pump_amm program id bytes");
  // BondingCurve fixture round trip
  const w=(n:bigint)=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(n);return b;};
  const creator=Keypair.generate().publicKey, qm=new PublicKey(WSOL_MINT);
  const curveBuf=Buffer.concat([Buffer.from([23,183,248,55,96,216,172,96]),w(1_073_000_000_000_000n),w(30_000_000_000n),w(793_100_000_000_000n),w(0n),w(1_000_000_000_000_000n),Buffer.from([0]),creator.toBuffer(),Buffer.from([0,0]),qm.toBuffer(),w(30n)]);
  const c=decodeBondingCurve(new Uint8Array(curveBuf));
  ok(c.virtualQuoteReserves===30_000_000_000n&&c.creator===creator.toBase58()&&c.quoteMint===WSOL_MINT&&c.creatorFeeBps===30n&&!c.complete,"BondingCurve decode");
  const legacy=decodeBondingCurve(new Uint8Array(curveBuf.subarray(0,8+41)));
  ok(legacy.quoteMint===null&&legacy.realTokenReserves===793_100_000_000_000n,"Legacy short curve decodes");
  // Pool fixture
  const keys=Array.from({length:7},()=>Keypair.generate().publicKey);
  const vq=Buffer.alloc(16); 
  const poolBuf=Buffer.concat([Buffer.from([241,154,109,4,17,177,109,188]),Buffer.from([254]),Buffer.from([0,0]),...keys.slice(0,6).map(k=>k.toBuffer()),w(5n),keys[6]!.toBuffer(),Buffer.from([0,0]),vq]);
  const pl=decodePool(new Uint8Array(poolBuf));
  ok(pl.baseMint===keys[1]!.toBase58()&&pl.quoteMint===keys[2]!.toBase58()&&pl.poolQuoteTokenAccount===keys[5]!.toBase58()&&pl.coinCreator===keys[6]!.toBase58(),"Pool decode");
  // FeeConfig fixture
  const u128=(n:bigint)=>{const b=Buffer.alloc(16);b.writeBigUInt64LE(n&((1n<<64n)-1n));b.writeBigUInt64LE(n>>64n,8);return b;};
  const fees=(a:bigint,b:bigint,c:bigint)=>Buffer.concat([w(a),w(b),w(c)]);
  const n=Buffer.alloc(4);n.writeUInt32LE(2);
  const fc=Buffer.concat([Buffer.alloc(8),Buffer.from([255]),creator.toBuffer(),fees(0n,95n,30n),n,u128(0n),fees(0n,95n,30n),u128(420_000_000_000n),fees(0n,90n,50n),Buffer.alloc(4),fees(0n,0n,0n)]);
  const cfg=decodeFeeConfig(new Uint8Array(fc));
  ok(cfg.tiers.length===2&&cfg.tiers[1]!.fees.creatorBps===50n,"FeeConfig decode");
  ok(feeForMarketCap(cfg,100n).protocolBps===95n&&feeForMarketCap(cfg,500_000_000_000n).protocolBps===90n,"Fee tier selection");
  // Math: initial pump curve
  const v={kind:"bonding_curve" as const,baseReserve:1_073_000_000_000_000n,quoteReserve:30_000_000_000n,maxTokensOut:793_100_000_000_000n,maxQuoteOut:0n+1n<<60n,supply:1_000_000_000_000_000n,fees:{lpBps:0n,protocolBps:95n,creatorBps:30n}};
  // known pump.fun result: 1 SOL buys ~ 34.5M tokens at start (before fees ~ 34.6M)
  const b=quoteBuy(v,1_000_000_000n);
  ok(b.tokensOut>34_000_000_000_000n&&b.tokensOut<35_000_000_000_000n,`1 SOL buy @ launch ≈ ${Number(b.tokensOut)/1e12}M tokens`);
  ok(marketCapLamports(v)===28_003_728_144n||Math.abs(Number(marketCapLamports(v))/1e9-27.96)<0.2,`initial mcap ≈ ${Number(marketCapLamports(v))/1e9} SOL`);
  // round trip loss ~ fees + impact
  const s=quoteSell({...v,baseReserve:v.baseReserve-b.tokensOut,quoteReserve:v.quoteReserve+b.net},b.tokensOut);
  ok(s.quoteOut<1_000_000_000n&&s.quoteOut>940_000_000n,`round trip returns ${Number(s.quoteOut)/1e9} SOL for 1 SOL`);
  const e=quoteExit({...v,maxQuoteOut:100_000_000_000n},500_000_000n);
  ok(e.totalCostPct>1.2&&e.totalCostPct<3,`exit 0.5 SOL cost ${e.totalCostPct.toFixed(2)}% (fees 1.25% + impact)`);
  const mx=maxExitForCost({...v,maxQuoteOut:100_000_000_000n},5);
  ok(mx>0n,`max exit @5% = ${Number(mx)/1e9} SOL`);
  console.log(fails?`${fails} FAILED`:"ALL PASSED"); process.exit(fails?1:0);
})();
