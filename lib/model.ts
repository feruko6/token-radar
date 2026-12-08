// Token Radar 2.0 -- the value model, the board builder and the farm-plan writer.
//
// Every protocol in the snapshot that records no token gets one question answered: if its
// record stayed exactly as it is, what would a launch be worth? The answer is a model of
// relative value, never a price forecast. One function scores every row from the
// snapshot's own figures:
//
//   implied = tvl_usd
//           x category_multiple          (how much of TVL a token in this category tends to capitalise)
//           x growth_multiplier          (the seven-day TVL change, damped and clamped)
//           x maturity_multiplier        (how long the protocol has run with no token)
//           x breadth_multiplier         (how many chains it runs on)
//
// No protocol name is special-cased. The category table is the only hand-set input, and it
// is printed on the page so a reader can audit it. The watchlist is the floor, never the
// ceiling: the board carries every watchlist protocol and every pre-token protocol below
// the floor. Above-floor protocols the house rule leaves out (wrapped, staked and bridged
// products) are shown apart, never ranked.

// ============================================================================
// Types
// ============================================================================

/** One protocol as it arrives from the sealed snapshot, before any scoring. */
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

/** The whole snapshot: a date, a source, a TVL floor and the protocols to score. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The tunable numbers behind the scoring function. */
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

/** A scored protocol: the implied value plus each multiplier that produced it. */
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

/** One ranked row on the board, ready for JSON. */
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

/** The compact row the dashboard reads; same ranking, fewer fields. */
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

/** A protocol whose token already trades; kept only for reference. */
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

/** An above-floor pre-token record the house rule sets aside, with the reason. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  reason: string;
}

/** Everything the dashboard needs: the ranked rows, the live set, the excluded set. */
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

/** Thrown when the snapshot file cannot be parsed into a usable shape. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

// ============================================================================
// Constants
// ============================================================================

/** Version tag carried into the board and the dashboard. */
export const MODEL_VERSION = 'radar-2.0';

/** The tunable defaults for the scoring function. */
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

// A token's value relative to the protocol's TVL, by DefiLlama category. These are the
// model's only hand-set numbers. Lower multiples are products whose TVL is borrowed from a
// token that already trades (bridges, liquid staking); higher multiples are categories
// that capture fees directly (chains, DEXs).
/** Category -> multiple of TVL, the only hand-set input in the model. */
export const CATEGORY_MULTIPLE: Record<string, number> = {
  Chain: 0.55,
  Dexs: 0.45,
  Lending: 0.34,
  CDP: 0.34,
  'Collateral Markets': 0.28,
  'Uncollateralized Lending': 0.24,
  RWA: 0.36,
  Yield: 0.3,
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
  Payments: 0.3,
  CeDeFi: 0.24,
  'Governance Incentives': 0.14,
  Perpetuals: 0.3,
  Derivatives: 0.26,
  'Interest Rate Derivatives': 0.24,
  'Prediction Market': 0.24,
  Bridge: 0.14,
  'Canonical Bridge': 0.12,
  'Cross Chain Bridge': 0.14,
  Launchpad: 0.35,
  'Liquidity Manager': 0.2,
  Farm: 0.18,
  'Leveraged Farming': 0.2,
  Stablecoin: 0.3,
  'Stablecoin Wrapper': 0.18,
  'Dual-Token Stablecoin': 0.22,
  'Crypto Card Issuer': 0.2,
  'Anchor BTC': 0.16,
  'Decentralized BTC': 0.18,
  'Liquid Staking Token': 0.14,
};

/** The multiple used when a protocol's category is missing or unknown. */
export const DEFAULT_CATEGORY_MULTIPLE = 0.22;

// Categories whose TVL is largely a wrapped, staked or bridged product of a token that
// already trades. They stay on the board when they fall below the floor, but they carry a
// lower multiple and a note.
/** Categories treated as a product of an already-trading token. */
export const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

// ============================================================================
// Small helpers
// ============================================================================

// A trailing version suffix such as " V2" or " 1.0" marks a release of another protocol.
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
// One day in milliseconds, used to turn a listing date into an age in days.
const DAY_MS = 86_400_000;

/** Return `value` when it is a finite number, otherwise `fallback`. */
const finite = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/**
 * Constrain a number to the closed range [low, high].
 *
 * @param value the number to clamp
 * @param low the smallest allowed value
 * @param high the largest allowed value
 */
export const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

/**
 * True when the protocol records no market cap, no CoinGecko id and no symbol.
 *
 * A blank token field is not proof that no token exists; it is the snapshot saying it
 * records none.
 */
export function isPreToken(protocol: SnapshotProtocol): boolean {
  return protocol.mcap_usd === null && protocol.gecko_id === null && protocol.symbol === null;
}

/**
 * True when a pre-token protocol is allowed to sit on the ranked board: it must be
 * pre-token, not an exchange record, and not a versioned release of another protocol.
 */
export function isRankable(protocol: SnapshotProtocol): boolean {
  return isPreToken(protocol) && protocol.category !== 'CEX' && !VERSIONED.test(protocol.name);
}

/**
 * True when a protocol looks like a wrapped, staked or bridged product of a token that
 * already trades, by category, by name word or by exchange prefix.
 */
export function isProductLike(protocol: SnapshotProtocol): boolean {
  return (
    (protocol.category !== null && PRODUCT_CATEGORIES.has(protocol.category)) ||
    WRAPPED_WORD.test(protocol.name) ||
    EXCHANGE_PREFIX.test(protocol.name)
  );
}

/**
 * Days between the snapshot date and the listing date, floored at zero.
 *
 * @returns the age in whole days, or null when either date is missing or unparseable
 */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const snapshotMs = Date.parse(`${asOf}T00:00:00Z`);
  const listedMs = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(snapshotMs) || !Number.isFinite(listedMs)) return null;
  return Math.max(0, Math.floor((snapshotMs - listedMs) / DAY_MS));
}

/**
 * The median of a list of numbers, rounded to the nearest integer.
 *
 * @returns the median, or the model's unknown-age fallback when the list is empty
 */
function median(values: number[]): number {
  if (values.length === 0) return MODEL.unknown_age_days;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

/**
 * The category multiple for a protocol, falling back to the default for a missing or
 * unknown category.
 */
export function categoryMultiple(category: string | null): number {
  return category === null
    ? DEFAULT_CATEGORY_MULTIPLE
    : (CATEGORY_MULTIPLE[category] ?? DEFAULT_CATEGORY_MULTIPLE);
}

// ============================================================================
// Scoring
// ============================================================================

/**
 * Score one protocol with the shared value model.
 *
 * The implied value is the protocol's TVL multiplied by four factors: the category
 * multiple, the damped seven-day growth, the maturity ramp and the chain breadth. A
 * protocol with no listing date borrows the peer-median age passed in by the caller.
 *
 * @param protocol the protocol to score
 * @param asOf the snapshot date, as `YYYY-MM-DD`
 * @param unknownAgeDays the age to assume when no listing date is recorded
 * @param model the tunable constants; defaults to {@link MODEL}
 */
export function scoreProtocol(
  protocol: SnapshotProtocol,
  asOf: string,
  unknownAgeDays: number,
  model: ModelConstants = MODEL,
): Score {
  const age = ageDays(asOf, protocol.listed_at);
  const ageForModel = age ?? unknownAgeDays;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const growthPct = clamp(finite(protocol.change_7d, 0), model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const catMult = categoryMultiple(protocol.category);
  const breadthMult =
    1 + model.breadth_step * Math.min(Math.max(protocol.chains.length - 1, 0), model.breadth_cap);
  const raw = protocol.tvl_usd * catMult * growthMult * maturityMult * breadthMult;
  const implied = clamp(Math.round(raw), 1, model.max_implied_usd);
  return {
    implied,
    multiple_of_tvl:
      protocol.tvl_usd > 0 ? Math.round((implied / protocol.tvl_usd) * 1e6) / 1e6 : 0,
    category_multiple: catMult,
    growth_pct: growthPct,
    growth_multiplier: Math.round(growthMult * 1e6) / 1e6,
    maturity_multiplier: Math.round(maturityMult * 1e6) / 1e6,
    breadth_multiplier: Math.round(breadthMult * 1e6) / 1e6,
    age,
    age_source: age === null ? 'peer-median' : 'listed',
  };
}

// ============================================================================
// Farm-plan text
// ============================================================================

/** The protocol's first chain, or a readable placeholder when it records none. */
function chainOf(protocol: SnapshotProtocol): string {
  return protocol.chains.length > 0 ? protocol.chains[0]! : 'its main chain';
}

/** A rough per-transaction gas band for the protocol's main chain. */
function gasFor(protocol: SnapshotProtocol): string {
  const chain = chainOf(protocol).toLowerCase();
  if (chain.includes('ethereum')) return '$4-$12 per transaction';
  if (chain.includes('solana')) return 'under $0.05 per transaction';
  if (
    chain.includes('base') ||
    chain.includes('arbitrum') ||
    chain.includes('optimism') ||
    chain.includes('polygon') ||
    chain.includes('unichain') ||
    chain.includes('berachain') ||
    chain.includes('monad') ||
    chain.includes('plasma') ||
    chain.includes('hyperliquid') ||
    chain.includes('binance')
  )
    return 'under $0.60 per transaction';
  if (chain.includes('bitcoin')) return '$1-$5 per transaction';
  return '$0.20-$1 per transaction';
}

/** A suggested capital clip, scaled to the protocol's TVL. */
function capitalFor(tvl: number): number {
  if (tvl >= 5_000_000_000) return 500;
  if (tvl >= 1_000_000_000) return 250;
  if (tvl >= 250_000_000) return 150;
  if (tvl >= 50_000_000) return 100;
  return 50;
}

/** A suggested hold, longer for younger protocols. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

/** The single qualifying action sentence for a protocol's category. */
function actionFor(protocol: SnapshotProtocol, capital: number, chain: string): string {
  const kind = (protocol.category ?? '').toLowerCase();
  const name = protocol.name;
  if (kind.includes('lend') || kind.includes('cdp') || kind.includes('collateral'))
    return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow about a quarter of it against the deposit so both sides count as activity.`;
  if (kind.includes('dex') || kind.includes('liquidity manager') || kind.includes('leveraged farm'))
    return `Provide $${capital} of USDC in a tight range around the current price in ${name}'s deepest pool on ${chain}, and keep the position in range.`;
  if (kind.includes('yield aggregator') || kind.includes('yield'))
    return `Deposit $${capital} of USDC into ${name}'s flagship vault on ${chain} and keep the vault shares rather than the underlying.`;
  if (kind.includes('basis'))
    return `Deposit $${capital} into ${name}'s basis or delta-neutral strategy on ${chain} and hold the receipt token.`;
  if (kind.includes('curator') || kind.includes('allocator'))
    return `Allocate $${capital} of USDC to a ${name} vault on ${chain} with a published risk mandate, and keep the shares.`;
  if (kind.includes('rwa'))
    return `Mint or subscribe to $${capital} of ${name}'s yield asset on ${chain}, then hold the receipt in the same wallet.`;
  if (kind.includes('chain'))
    return `Bridge $${capital} of USDC to ${name}, then supply it to the chain's main lending market and keep the position open.`;
  if (kind.includes('payment'))
    return `Route $${capital} of stablecoin volume through ${name} on ${chain} over several weeks, and keep a small balance parked in its app.`;
  if (kind.includes('restak') || kind.includes('staking') || kind.includes('stake'))
    return `Stake $${capital} of ${chain}'s staking asset through ${name} and keep the liquid receipt token in the same wallet.`;
  if (kind.includes('perpetual') || kind.includes('derivative') || kind.includes('options'))
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge so the account records volume without full exposure.`;
  if (kind.includes('prediction'))
    return `Fund $${capital} into ${name} on ${chain} and place one small position on a market you already follow.`;
  if (kind.includes('bridge'))
    return `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds in the chain's main app.`;
  if (kind.includes('stable'))
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and keep the position open.`;
  if (kind.includes('insurance'))
    return `Buy $${capital} of cover from ${name} on ${chain} for a position you already hold, and keep the policy active.`;
  if (kind.includes('governance'))
    return `Deposit $${capital} into ${name}'s incentivised pool on ${chain} and vote on one proposal each week.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open through the next snapshot.`;
}

/**
 * Build the seven-step farm plan for a protocol.
 *
 * Each step carries a cost and a time estimate; any step longer than 600 characters is
 * trimmed so the dossier stays inside its text cap.
 *
 * @param protocol the protocol the plan is for
 * @param age the protocol's age in days, or null when unknown
 */
export function farmSteps(protocol: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(protocol);
  const capital = capitalFor(protocol.tvl_usd);
  const hold = holdDaysFor(age);
  const weeks = Math.max(4, Math.round(hold / 14));
  const gas = gasFor(protocol);
  const steps = [
    `Create a fresh wallet for this farm and keep its seed phrase offline; never reuse a wallet that holds long-term funds. Cost: under $1 in setup fees. Time: 5 minutes.`,
    `Fund the wallet with $${capital} of USDC on ${chain}, bridging from Ethereum or withdrawing from an exchange. Cost: ${gas} in gas plus any bridge fee. Time: 10-20 minutes.`,
    `${actionFor(protocol, capital, chain)} Cost: $${capital} of capital plus ${gas}. Time: 15 minutes.`,
    `Make one qualifying action a week for ${weeks} weeks: a deposit, a borrow, a repay, a swap or a governance vote. Cost: about ${gas} a week. Time: 10 minutes a week.`,
    `Keep the position open for at least ${hold} days so the activity lands in several snapshots rather than one. Cost: the $${capital} stays locked or at risk. Time: ${hold} days.`,
    `Watch ${protocol.name}'s official docs and announcement channel for a points season or a token notice, and claim only from the protocol's own site. Cost: nothing, and never pay to claim. Time: 10 minutes a week.`,
    `Record the entry, every transaction and the exit plan in a farm log, then unwind in one transaction when the hold ends. Cost: ${gas} to exit. Time: 20 minutes.`,
  ];
  return steps.map((step) => (step.length > 600 ? `${step.slice(0, 596)}...` : step));
}

// ============================================================================
// Board construction
// ============================================================================

/** Why an above-floor pre-token record was left off the ranked board. */
function excludedReason(protocol: SnapshotProtocol): string {
  if (protocol.category === 'CEX') return 'an exchange record, not a launch candidate';
  if (isProductLike(protocol)) return 'a wrapped, staked or bridged product of a token that already trades';
  if (VERSIONED.test(protocol.name)) return 'a versioned release of another protocol';
  if (EXCHANGE_PREFIX.test(protocol.name)) return 'an exchange-branded product';
  return 'above the floor but left out by the house rule';
}

/**
 * Build the ranked board.
 *
 * The board carries every watchlist protocol plus every rankable pre-token protocol below
 * the floor. Rows are sorted by implied value, ties broken by slug, then ranked from one.
 *
 * @param snapshot the parsed snapshot
 */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const bySlug = new Map(snapshot.protocols.map((protocol) => [protocol.slug, protocol]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const protocol = bySlug.get(slug);
    if (protocol !== undefined) chosen.set(slug, protocol);
  }
  for (const protocol of snapshot.protocols) {
    if (!chosen.has(protocol.slug) && isRankable(protocol) && protocol.tvl_usd < snapshot.floor_usd) {
      chosen.set(protocol.slug, protocol);
    }
  }

  const ages = [...chosen.values()]
    .map((protocol) => ageDays(snapshot.as_of, protocol.listed_at))
    .filter((age): age is number => age !== null);
  const unknownAge = median(ages);

  const scored = [...chosen.values()].map((protocol) => ({
    protocol,
    score: scoreProtocol(protocol, snapshot.as_of, unknownAge),
  }));
  scored.sort(
    (a, b) =>
      b.score.implied - a.score.implied ||
      (a.protocol.slug < b.protocol.slug ? -1 : a.protocol.slug > b.protocol.slug ? 1 : 0),
  );
  return scored.map((entry, index) => ({
    rank: index + 1,
    slug: entry.protocol.slug,
    name: entry.protocol.name,
    category: entry.protocol.category,
    chains: entry.protocol.chains,
    tvl_usd: entry.protocol.tvl_usd,
    change_7d: entry.protocol.change_7d,
    mcap_usd: entry.protocol.mcap_usd,
    listed_at: entry.protocol.listed_at,
    gecko_id: entry.protocol.gecko_id,
    symbol: entry.protocol.symbol,
    token_status: 'pre-token',
    tier: snapshot.watchlist.includes(entry.protocol.slug) ? 'watchlist' : 'early',
    structure: isProductLike(entry.protocol) ? 'product-like' : 'direct',
    age_days: entry.score.age,
    age_source: entry.score.age_source,
    implied_value_usd: entry.score.implied,
    multiple_of_tvl: entry.score.multiple_of_tvl,
    model: {
      category_multiple: entry.score.category_multiple,
      growth_pct: entry.score.growth_pct,
      growth_multiplier: entry.score.growth_multiplier,
      maturity_multiplier: entry.score.maturity_multiplier,
      breadth_multiplier: entry.score.breadth_multiplier,
    },
    farm_steps: farmSteps(entry.protocol, entry.score.age),
  }));
}

/** The 24 largest protocols whose token already trades, largest market cap first. */
function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((protocol) => !isPreToken(protocol) && protocol.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 24)
    .map((protocol) => ({
      slug: protocol.slug,
      name: protocol.name,
      category: protocol.category,
      chains: protocol.chains,
      tvl_usd: protocol.tvl_usd,
      mcap_usd: protocol.mcap_usd,
      change_7d: protocol.change_7d,
      symbol: protocol.symbol,
    }));
}

/** Above-floor pre-token records outside the watchlist, largest TVL first. */
function excludedRows(snapshot: Snapshot): ExcludedRow[] {
  return snapshot.protocols
    .filter(
      (protocol) =>
        isPreToken(protocol) &&
        protocol.tvl_usd >= snapshot.floor_usd &&
        !snapshot.watchlist.includes(protocol.slug),
    )
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .map((protocol) => ({
      slug: protocol.slug,
      name: protocol.name,
      category: protocol.category,
      chains: protocol.chains,
      tvl_usd: protocol.tvl_usd,
      change_7d: protocol.change_7d,
      reason: excludedReason(protocol),
    }));
}

/**
 * Build the board and the full radar payload the dashboard reads.
 *
 * @param snapshot the parsed snapshot
 * @returns the ranked board plus the dashboard data, counts and all
 */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const rows: RadarRow[] = board.map((row) => ({
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    age_source: row.age_source,
    implied_value_usd: row.implied_value_usd,
    multiple_of_tvl: row.multiple_of_tvl,
    category_multiple: row.model.category_multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
    tier: row.tier,
    structure: row.structure,
    farm_steps: row.farm_steps,
  }));
  const ages = rows.map((row) => row.age_days).filter((age): age is number => age !== null);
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
    early_size: rows.filter((row) => row.tier === 'early').length,
    live_size: liveRows(snapshot).length,
    excluded_size: excludedRows(snapshot).length,
    median_age_days: median(ages),
    total_implied_usd: rows.reduce((sum, row) => sum + row.implied_value_usd, 0),
    rows,
    live: liveRows(snapshot),
    excluded: excludedRows(snapshot),
  };
  return { board, radar };
}

// ============================================================================
// Snapshot parsing and the board gate
// ============================================================================

/**
 * Parse and validate a snapshot file.
 *
 * @param text the raw JSON text
 * @throws {SnapshotError} when the JSON is malformed or a required field is missing
 */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    throw new SnapshotError('snapshot.json is not a JSON object');
  const source = raw as Record<string, unknown>;
  if (typeof source.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(source.as_of))
    throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof source.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof source.floor_usd !== 'number' || !Number.isSafeInteger(source.floor_usd) || source.floor_usd <= 0)
    throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(source.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(source.watchlist) || source.watchlist.some((slug) => typeof slug !== 'string'))
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = source.protocols.map((entry, index) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry))
      throw new SnapshotError(`snapshot.json's protocol ${index} is not an object`);
    const protocol = entry as Record<string, unknown>;
    if (
      typeof protocol.slug !== 'string' ||
      typeof protocol.name !== 'string' ||
      typeof protocol.tvl_usd !== 'number' ||
      !Number.isFinite(protocol.tvl_usd)
    ) {
      throw new SnapshotError(`snapshot.json's protocol ${index} lacks a slug, a name or a TVL`);
    }
    return {
      slug: protocol.slug,
      name: protocol.name,
      category: typeof protocol.category === 'string' ? protocol.category : null,
      chains: Array.isArray(protocol.chains)
        ? protocol.chains.filter((chain): chain is string => typeof chain === 'string')
        : [],
      tvl_usd: protocol.tvl_usd,
      change_7d:
        typeof protocol.change_7d === 'number' && Number.isFinite(protocol.change_7d)
          ? protocol.change_7d
          : null,
      mcap_usd:
        typeof protocol.mcap_usd === 'number' && Number.isFinite(protocol.mcap_usd)
          ? protocol.mcap_usd
          : null,
      listed_at: typeof protocol.listed_at === 'string' ? protocol.listed_at : null,
      gecko_id: typeof protocol.gecko_id === 'string' ? protocol.gecko_id : null,
      symbol: typeof protocol.symbol === 'string' ? protocol.symbol : null,
    };
  });
  return {
    as_of: source.as_of,
    source: source.source,
    floor_usd: source.floor_usd,
    protocols,
    watchlist: source.watchlist as string[],
  };
}

/**
 * Check a finished board against the snapshot.
 *
 * @returns a human-readable problem, or null when the board is sound
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((row) => row.slug));
  const missing = snapshot.watchlist.filter((slug) => !slugs.has(slug));
  if (missing.length > 0)
    return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing
      .slice(0, 5)
      .join(', ')}`;
  const ranks = board.map((row) => row.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++)
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd)
      return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const row of board) {
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12)
      return `${row.slug} has ${row.farm_steps.length} farm steps`;
    for (const step of row.farm_steps)
      if (step.length < 20 || step.length > 600)
        return `${row.slug} has a farm step of ${step.length} characters`;
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0)
      return `${row.slug} has implied value ${row.implied_value_usd}`;
  }
  return null;
}

/**
 * Wrap the radar payload as the `window.RADAR` script the dashboard loads.
 *
 * @param radar the data produced by {@link buildRadar}
 */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
