// Verified against the official pump-fun/pump-public-docs IDLs and READMEs.
export const PUMP_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
export const PUMP_AMM_PROGRAM = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
export const PUMP_FEE_PROGRAM = "pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const TOKEN_DECIMALS = 6; // pump.fun tokens
// fee_config PDA second seed (constant listed in the IDL, same for pump and pump_amm under fee program)
export const FEE_CONFIG_SEED2 = new Uint8Array([
  1, 86, 224, 246, 147, 102, 90, 207, 68, 219, 21, 104, 191, 23, 91, 170, 81, 137, 203, 151, 245, 210, 255, 59, 101, 93, 43, 182, 253, 109, 24, 176,
]);
// Anchor account discriminators (from the IDLs)
export const DISC_BONDING_CURVE = [23, 183, 248, 55, 96, 216, 172, 96];
export const DISC_POOL = [241, 154, 109, 4, 17, 177, 109, 188];
