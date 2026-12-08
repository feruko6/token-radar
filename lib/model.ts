// Token Radar 2.0: the value model, the board builder and the farm-plan writer.
//
// The board answers one question for every protocol that records no token: if its record stayed as it
// is, what would a launch be worth? It is a model of relative value, not a price forecast. Every row is
// scored by the same function of the snapshot's own figures:
//
//   implied = tvl_usd
//           x category_multiple          (how much of TVL a token in this category tends to capitalise)
//           x growth_multiplier          (the seven-day TVL change, damped and clamped)
//           x maturity_multiplier        (how long the protocol has run with no token)
//           x breadth_multiplier         (how many chains it runs on)
//
// No protocol name is special-cased. The category table is the only hand-set input, and it is stated
// on the page so a reader can audit it. The watchlist is the floor, never the ceiling: the board carries
// every watchlist protocol and every pre-token protocol below the floor. Above-floor protocols the house
// rule leaves out (wrapped, staked and bridged products) are shown apart, never ranked.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelConstants {
  growth_floor: number;
  growth_cap: number;
  growth_weight: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_step: number;
  breadth_cap: number;
  max_implied_usd: number;
}

export const MODEL_VERSION = 'radar-2.0';

export const MODEL: ModelConstants = {
  growth_floor: -40,
  growth_cap: 80,
  growth_weight: 0.35,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_days: 1460,
  unknown_age_days: 486,
  breadth_step: 0.02,
  breadth_cap: 4,
  max_implied_usd: 100_000_000_000_000,
};

// A token's value relative to the protocol's TVL, by DefiLlama category. These are the model's only
// hand-set numbers. Lower multiples are products whose TVL is borrowed from a token that already trades
// (bridges, liquid staking); higher multiples are categories that capture fees directly (chains, DEXs).
export const CATEGORY_MULTIPLE: Record<string, number> = {
  Chain: 0.55,
  Dexs: 0.45,
  Lending: 0.34,
  CDP: 0.34,
  'Collateral Markets': 0.28,
  'Uncollateralized Lending': 0.24,
  RWA: 0.36,
  Yield: 0.30,
  'Yield Aggregator': 0.24,
  'Basis Trading': 0.22,
  'Risk Curators': 0.16,
  'Onchain Capital Allocator': 0.16,
  Restaking: 0.26,
  'Liquid Restaking': 0.18,
  'Staking Pool': 0.22,
  'Liquid Staking': 0.14,
  'Restaked BTC': 0.12,
  Insurance: 0.22,
  Payments: 0.30,
  CeDeFi: 0.24,
  'Governance Incentives': 0.14,
  Perpetuals: 0.30,
  Derivatives: 0.26,
  'Interest Rate Derivatives': 0.24,
  'Prediction Market': 0.24,
  Bridge: 0.14,
  'Canonical Bridge': 0.12,
  'Cross Chain Bridge': 0.14,
  Launchpad: 0.35,
  'Liquidity Manager': 0.20,
  Farm: 0.18,
  'Leveraged Farming': 0.20,
  Stablecoin: 0.30,
  'Stablecoin Wrapper': 0.18,
  'Dual-Token Stablecoin': 0.22,
  'Crypto Card Issuer': 0.20,
  'Anchor BTC': 0.16,
  'Decentralized BTC': 0.18,
  'Liquid Staking Token': 0.14,
};

export const DEFAULT_CATEGORY_MULTIPLE = 0.22;

// Categories whose TVL is largely a wrapped, staked or bridged product of a token that already trades.
// They stay on the board when they fall below the floor, but they carry a lower multiple and a note.
export const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const DAY_MS = 86_400_000;

const finite = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

export const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

export function isProductLike(p: SnapshotProtocol): boolean {
  return (
    (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) ||
    WRAPPED_WORD.test(p.name) ||
    EXCHANGE_PREFIX.test(p.name)
  );
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

function median(values: number[]): number {
  if (values.length === 0) return MODEL.unknown_age_days;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

export function categoryMultiple(category: string | null): number {
  return category === null ? DEFAULT_CATEGORY_MULTIPLE : (CATEGORY_MULTIPLE[category] ?? DEFAULT_CATEGORY_MULTIPLE);
}

export interface Score {
  implied: number;
  multiple_of_tvl: number;
  category_multiple: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  age: number | null;
  age_source: 'listed' | 'peer-median';
}

export function scoreProtocol(p: SnapshotProtocol, asOf: string, unknownAgeDays: number, model: ModelConstants = MODEL): Score {
  const age = ageDays(asOf, p.listed_at);
  const ageForModel = age ?? unknownAgeDays;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const growthPct = clamp(finite(p.change_7d, 0), model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const catMult = categoryMultiple(p.category);
  const breadth = 1 + model.breadth_step * Math.min(Math.max(p.chains.length - 1, 0), model.breadth_cap);
  const raw = p.tvl_usd * catMult * growthMult * maturityMult * breadth;
  const implied = clamp(Math.round(raw), 1, model.max_implied_usd);
  return {
    implied,
    multiple_of_tvl: p.tvl_usd > 0 ? Math.round((implied / p.tvl_usd) * 1e6) / 1e6 : 0,
    category_multiple: catMult,
    growth_pct: growthPct,
    growth_multiplier: Math.round(growthMult * 1e6) / 1e6,
    maturity_multiplier: Math.round(maturityMult * 1e6) / 1e6,
    breadth_multiplier: Math.round(breadth * 1e6) / 1e6,
    age,
    age_source: age === null ? 'peer-median' : 'listed',
  };
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  tier: 'watchlist' | 'early';
  structure: 'direct' | 'product-like';
  age_days: number | null;
  age_source: 'listed' | 'peer-median';
  implied_value_usd: number;
  multiple_of_tvl: number;
  model: {
    category_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  age_source: 'listed' | 'peer-median';
  implied_value_usd: number;
  multiple_of_tvl: number;
  category_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  tier: 'watchlist' | 'early';
  structure: 'direct' | 'product-like';
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  symbol: string | null;
}

export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  reason: string;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  constants: ModelConstants;
  category_multiples: { category: string; multiple: number }[];
  scanned: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  excluded_size: number;
  median_age_days: number;
  total_implied_usd: number;
  rows: RadarRow[];
  live: LiveRow[];
  excluded: ExcludedRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function gasFor(p: SnapshotProtocol): string {
  const c = chainOf(p).toLowerCase();
  if (c.includes('ethereum')) return '$4-$12 per transaction';
  if (c.includes('solana')) return 'under $0.05 per transaction';
  if (
    c.includes('base') ||
    c.includes('arbitrum') ||
    c.includes('optimism') ||
    c.includes('polygon') ||
    c.includes('unichain') ||
    c.includes('berachain') ||
    c.includes('monad') ||
    c.includes('plasma') ||
    c.includes('hyperliquid') ||
    c.includes('binance')
  )
    return 'under $0.60 per transaction';
  if (c.includes('bitcoin')) return '$1-$5 per transaction';
  return '$0.20-$1 per transaction';
}

function capitalFor(tvl: number): number {
  if (tvl >= 5_000_000_000) return 500;
  if (tvl >= 1_000_000_000) return 250;
  if (tvl >= 250_000_000) return 150;
  if (tvl >= 50_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow about a quarter of it against the deposit so both sides count as activity.`;
  if (c.includes('dex') || c.includes('liquidity manager') || c.includes('leveraged farm'))
    return `Provide $${capital} of USDC in a tight range around the current price in ${name}'s deepest pool on ${chain}, and keep the position in range.`;
  if (c.includes('yield aggregator') || c.includes('yield'))
    return `Deposit $${capital} of USDC into ${name}'s flagship vault on ${chain} and keep the vault shares rather than the underlying.`;
  if (c.includes('basis'))
    return `Deposit $${capital} into ${name}'s basis or delta-neutral strategy on ${chain} and hold the receipt token.`;
  if (c.includes('curator') || c.includes('allocator'))
    return `Allocate $${capital} of USDC to a ${name} vault on ${chain} with a published risk mandate, and keep the shares.`;
  if (c.includes('rwa'))
    return `Mint or subscribe to $${capital} of ${name}'s yield asset on ${chain}, then hold the receipt in the same wallet.`;
  if (c.includes('chain'))
    return `Bridge $${capital} of USDC to ${name}, then supply it to the chain's main lending market and keep the position open.`;
  if (c.includes('payment'))
    return `Route $${capital} of stablecoin volume through ${name} on ${chain} over several weeks, and keep a small balance parked in its app.`;
  if (c.includes('restak') || c.includes('staking') || c.includes('stake'))
    return `Stake $${capital} of ${chain}'s staking asset through ${name} and keep the liquid receipt token in the same wallet.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options'))
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge so the account records volume without full exposure.`;
  if (c.includes('prediction'))
    return `Fund $${capital} into ${name} on ${chain} and place one small position on a market you already follow.`;
  if (c.includes('bridge'))
    return `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds in the chain's main app.`;
  if (c.includes('stable'))
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and keep the position open.`;
  if (c.includes('insurance'))
    return `Buy $${capital} of cover from ${name} on ${chain} for a position you already hold, and keep the policy active.`;
  if (c.includes('governance'))
    return `Deposit $${capital} into ${name}'s incentivised pool on ${chain} and vote on one proposal each week.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open through the next snapshot.`;
}

export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const weeks = Math.max(4, Math.round(hold / 14));
  const gas = gasFor(p);
  const steps = [
    `Create a fresh wallet for this farm and keep its seed phrase offline; never reuse a wallet that holds long-term funds. Cost: under $1 in setup fees. Time: 5 minutes.`,
    `Fund the wallet with $${capital} of USDC on ${chain}, bridging from Ethereum or withdrawing from an exchange. Cost: ${gas} in gas plus any bridge fee. Time: 10-20 minutes.`,
    `${actionFor(p, capital, chain)} Cost: $${capital} of capital plus ${gas}. Time: 15 minutes.`,
    `Make one qualifying action a week for ${weeks} weeks: a deposit, a borrow, a repay, a swap or a governance vote. Cost: about ${gas} a week. Time: 10 minutes a week.`,
    `Keep the position open for at least ${hold} days so the activity lands in several snapshots rather than one. Cost: the $${capital} stays locked or at risk. Time: ${hold} days.`,
    `Watch ${p.name}'s official docs and announcement channel for a points season or a token notice, and claim only from the protocol's own site. Cost: nothing, and never pay to claim. Time: 10 minutes a week.`,
    `Record the entry, every transaction and the exit plan in a farm log, then unwind in one transaction when the hold ends. Cost: ${gas} to exit. Time: 20 minutes.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}

function excludedReason(p: SnapshotProtocol): string {
  if (p.category === 'CEX') return 'an exchange record, not a launch candidate';
  if (isProductLike(p)) return 'a wrapped, staked or bridged product of a token that already trades';
  if (VERSIONED.test(p.name)) return 'a versioned release of another protocol';
  if (EXCHANGE_PREFIX.test(p.name)) return 'an exchange-branded product';
  return 'above the floor but left out by the house rule';
}

export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd) chosen.set(p.slug, p);
  }

  const ages = [...chosen.values()]
    .map((p) => ageDays(snapshot.as_of, p.listed_at))
    .filter((a): a is number => a !== null);
  const unknownAge = median(ages);

  const scored = [...chosen.values()].map((p) => ({ p, score: scoreProtocol(p, snapshot.as_of, unknownAge) }));
  scored.sort((a, b) => b.score.implied - a.score.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    tier: snapshot.watchlist.includes(s.p.slug) ? 'watchlist' : 'early',
    structure: isProductLike(s.p) ? 'product-like' : 'direct',
    age_days: s.score.age,
    age_source: s.score.age_source,
    implied_value_usd: s.score.implied,
    multiple_of_tvl: s.score.multiple_of_tvl,
    model: {
      category_multiple: s.score.category_multiple,
      growth_pct: s.score.growth_pct,
      growth_multiplier: s.score.growth_multiplier,
      maturity_multiplier: s.score.maturity_multiplier,
      breadth_multiplier: s.score.breadth_multiplier,
    },
    farm_steps: farmSteps(s.p, s.score.age),
  }));
}

function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      symbol: p.symbol,
    }));
}

function excludedRows(snapshot: Snapshot): ExcludedRow[] {
  return snapshot.protocols
    .filter((p) => isPreToken(p) && p.tvl_usd >= snapshot.floor_usd && !snapshot.watchlist.includes(p.slug))
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      reason: excludedReason(p),
    }));
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const rows: RadarRow[] = board.map((r) => ({
    rank: r.rank,
    slug: r.slug,
    name: r.name,
    category: r.category,
    chains: r.chains,
    tvl_usd: r.tvl_usd,
    change_7d: r.change_7d,
    listed_at: r.listed_at,
    age_days: r.age_days,
    age_source: r.age_source,
    implied_value_usd: r.implied_value_usd,
    multiple_of_tvl: r.multiple_of_tvl,
    category_multiple: r.model.category_multiple,
    growth_multiplier: r.model.growth_multiplier,
    maturity_multiplier: r.model.maturity_multiplier,
    breadth_multiplier: r.model.breadth_multiplier,
    tier: r.tier,
    structure: r.structure,
    farm_steps: r.farm_steps,
  }));
  const ages = rows.map((r) => r.age_days).filter((a): a is number => a !== null);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    constants: MODEL,
    category_multiples: Object.entries(CATEGORY_MULTIPLE)
      .map(([category, multiple]) => ({ category, multiple }))
      .sort((a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : 1)),
    scanned: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: rows.filter((r) => r.tier === 'early').length,
    live_size: liveRows(snapshot).length,
    excluded_size: excludedRows(snapshot).length,
    median_age_days: median(ages),
    total_implied_usd: rows.reduce((n, r) => n + r.implied_value_usd, 0),
    rows,
    live: liveRows(snapshot),
    excluded: excludedRows(snapshot),
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
