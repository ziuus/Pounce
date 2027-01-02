export type MatchTier = "exact" | "prefix" | "substring" | "fuzzy";

export interface Target {
  readonly id: string;
  readonly label: string;
  readonly role?: string;
  readonly formGroup?: string;
  readonly primaryAction?: boolean;
  readonly proximity?: number;
  readonly hidden?: boolean;
}

export interface SearchOptions {
  readonly usageHistory?: ReadonlyMap<string, number>;
}

export interface RankedTarget {
  readonly target: Target;
  readonly matchTier: MatchTier;
  readonly usageCount: number;
  readonly originalIndex: number;
}

export type HintedTarget = RankedTarget & {
  readonly hint: string;
};

const MATCH_TIER_ORDER: Record<MatchTier, number> = {
  exact: 0,
  prefix: 1,
  substring: 2,
  fuzzy: 3,
};

function normalize(value: string): string {
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase().normalize("NFC");
}

function tokens(value: string): string[] {
  // Combining marks carry meaning in many scripts; splitting on them can
  // turn distinct visible words into the same exact token sequence.
  return value.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? [];
}

function wordCharacters(value: string): string[] {
  // Keep each letter/number and its attached marks together. Matching
  // UTF-16 halves loses supplementary characters; matching loose marks
  // would borrow a vowel sign from a different letter in a word.
  return value.match(/[\p{L}\p{N}]\p{M}*/gu) ?? [];
}

interface PreparedQuery {
  readonly normalized: string;
  readonly tokens: readonly string[];
  readonly compact: string;
  readonly characters: readonly string[];
}

function prepareQuery(query: string): PreparedQuery {
  // Keep the existing normalization of the already-normalized query, but
  // perform query-only work once rather than for every target.
  const normalized = normalize(query);
  const queryTokens = tokens(normalized);
  const compact = queryTokens.join("");
  return { normalized, tokens: queryTokens, compact, characters: wordCharacters(compact) };
}

function containsInOrder(text: string, queryCharacters: readonly string[]): boolean {
  if (queryCharacters.length < 2) return false;
  let queryIndex = 0;

  for (const character of wordCharacters(text)) {
    if (character === queryCharacters[queryIndex]) {
      queryIndex += 1;
      if (queryIndex === queryCharacters.length) {
        return true;
      }
    }
  }

  return false;
}

function getMatchTier(label: string, query: PreparedQuery): MatchTier | undefined {
  const normalizedLabel = normalize(label);
  const labelTokens = tokens(normalizedLabel);

  if (
    normalizedLabel === query.normalized ||
    query.tokens.length > 0 &&
      query.tokens.every((queryToken) => labelTokens.includes(queryToken))
  ) {
    return "exact";
  }

  if (
    query.tokens.length > 0 &&
    query.tokens.every((queryToken) =>
      labelTokens.some((labelToken) => labelToken.startsWith(queryToken)),
    )
  ) {
    return "prefix";
  }

  const compactLabel = labelTokens.join("");

  if (query.compact.length > 0 && compactLabel.includes(query.compact)) {
    return "substring";
  }

  if (containsInOrder(compactLabel, query.characters)) {
    return "fuzzy";
  }

  return undefined;
}

function usageFor(
  targetId: string,
  usageHistory: ReadonlyMap<string, number> | undefined,
): number {
  const usageCount = usageHistory?.get(targetId) ?? 0;
  return Number.isFinite(usageCount) && usageCount > 0 ? usageCount : 0;
}

function compareDescending(left: number, right: number): number {
  if (left === right) {
    return 0;
  }

  return left > right ? -1 : 1;
}

function compareAscending(left: number, right: number): number {
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}

export function rankTargets(
  targets: readonly Target[],
  query: string,
  options: SearchOptions = {},
): RankedTarget[] {
  const normalizedQuery = normalize(query);
  const preparedQuery = normalizedQuery ? prepareQuery(normalizedQuery) : undefined;
  const ranked: RankedTarget[] = [];

  targets.forEach((target, originalIndex) => {
    if (normalizedQuery && target.hidden) {
      return;
    }

    const matchTier = preparedQuery
      ? getMatchTier(target.label, preparedQuery)
      : "exact";

    if (!matchTier) {
      return;
    }

    ranked.push({
      target,
      matchTier,
      usageCount: usageFor(target.id, options.usageHistory),
      originalIndex,
    });
  });

  ranked.sort((left, right) => {
    const tierComparison = compareAscending(
      MATCH_TIER_ORDER[left.matchTier],
      MATCH_TIER_ORDER[right.matchTier],
    );
    if (tierComparison !== 0) {
      return tierComparison;
    }

    const primaryComparison = compareDescending(
      left.target.primaryAction ? 1 : 0,
      right.target.primaryAction ? 1 : 0,
    );
    if (primaryComparison !== 0) {
      return primaryComparison;
    }

    const usageComparison = compareDescending(
      left.usageCount,
      right.usageCount,
    );
    if (usageComparison !== 0) {
      return usageComparison;
    }

    const proximityComparison = compareAscending(
      left.target.proximity ?? Number.POSITIVE_INFINITY,
      right.target.proximity ?? Number.POSITIVE_INFINITY,
    );
    if (proximityComparison !== 0) {
      return proximityComparison;
    }

    return compareAscending(left.originalIndex, right.originalIndex);
  });

  return ranked;
}

export function assignHints(
  targets: readonly RankedTarget[],
): HintedTarget[] {
  const width = String(Math.max(targets.length, 1)).length;

  return targets.map((target, index) => ({
    ...target,
    hint: String(index + 1).padStart(width, "0"),
  }));
}

export function searchTargets(
  targets: readonly Target[],
  query: string,
  options: SearchOptions = {},
): HintedTarget[] {
  return assignHints(rankTargets(targets, query, options));
}
