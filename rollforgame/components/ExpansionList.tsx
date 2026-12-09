import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MIN_TARGET } from '@/components/IconButton';
import { cardShape } from '@/components/Themed';
import { mergeExpansions, orderExpansions, type ExpansionLink } from '@/services/expansions';
import { getExpansionInfo, thumbUri, type ExpansionInfo } from '@/services/expansionThumbs';
import { useAppTheme } from '@/theme/useAppTheme';
import type { GameEntry } from '@/types/bgg';

/** Rows shown before "Show all N". */
export const EXPANSION_PREVIEW = 15;
/**
 * Most rows looked up at once (two BGG requests). With "Show all" the next
 * ones are asked for once these land, and only while the page is open.
 */
export const THUMB_LOOKUP_MAX = 40;
/** The thumbnail's side, in points. */
export const EXPANSION_THUMB = 32;

/**
 * "Expansions (N)" under a base game's main info: collapsed until tapped,
 * then a list that opens each expansion's page. Nothing for an expansion or
 * a game with no known expansions.
 */
export function ExpansionList({
  baseId,
  baseName,
  isExpansion,
  ownGames,
  friendGames,
  links,
}: {
  baseId: string;
  baseName: string;
  isExpansion: boolean;
  ownGames: GameEntry[];
  friendGames: GameEntry[];
  links?: ExpansionLink[];
}) {
  const theme = useAppTheme();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const merged = useMemo(
    () => (isExpansion ? [] : mergeExpansions({ baseId, baseName, ownGames, friendGames, links })),
    [isExpansion, baseId, baseName, ownGames, friendGames, links]
  );
  // Picture, popularity and year from BGG, looked up once the list is open:
  // first the rows on screen and the real expansions (so the most popular
  // can come first), then, after "Show all", the rest. Each id is asked about
  // once per list: a lookup still running is not repeated, and its answer is
  // kept when it lands.
  const [info, setInfo] = useState<Record<string, ExpansionInfo>>({});
  const rows = useMemo(() => orderExpansions(merged, info), [merged, info]);
  const asked = useRef(new Set<string>());
  const shownRows = all ? rows : rows.slice(0, EXPANSION_PREVIEW);
  // Real expansions beyond the preview are looked up only in the first
  // lookup, to rank them; after that only rows on screen are.
  const ranking = asked.current.size < THUMB_LOOKUP_MAX ? rows.filter((r) => !r.minor) : [];
  const wanted = open ? [...shownRows, ...ranking] : [];
  const wantedKey = [...new Set(wanted.map((r) => r.id))]
    .filter((id) => !asked.current.has(id))
    .slice(0, THUMB_LOOKUP_MAX)
    .join(',');
  useEffect(() => {
    if (!wantedKey) return;
    const ids = wantedKey.split(',');
    ids.forEach((id) => asked.current.add(id));
    let live = true;
    // Leaving the page (or closing the list) stops the lookup between batches.
    getExpansionInfo(ids, { isCancelled: () => !live }).then((got) => {
      if (live && Object.keys(got).length > 0) setInfo((prev) => ({ ...prev, ...got }));
    });
    return () => {
      live = false;
    };
  }, [wantedKey]);

  if (rows.length === 0) return null;
  const shown = shownRows;
  const c = theme.colors;

  return (
    <View className="bg-surface border-border mb-5" style={cardShape(theme)}>
      <TouchableOpacity
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityLabel={`Expansions, ${rows.length}`}
        accessibilityState={{ expanded: open }}
        className="flex-row items-center justify-between px-4"
        style={{ minHeight: MIN_TARGET }}
      >
        <Text className="text-textPrimary text-sm font-semibold">Expansions ({rows.length})</Text>
        <Text className="text-textSecondary text-sm">{open ? '▾' : '▸'}</Text>
      </TouchableOpacity>
      {open && (
        <View>
          {shown.map((r) => (
            <TouchableOpacity
              key={r.id}
              onPress={() => router.push({ pathname: '/game/[id]', params: { id: r.id, name: r.name } })}
              accessibilityRole="button"
              accessibilityLabel={`${r.name}${r.year ? `, ${r.year}` : ''}${r.owned ? ', owned' : ''}`}
              className="px-4 border-t border-border"
              style={{ minHeight: MIN_TARGET, flexDirection: 'row', alignItems: 'center' }}
            >
              <ExpansionThumb uri={thumbUri(r.thumbnail || info[r.id]?.thumbnail)} fallback={c.surfaceAlt} />
              <View className="flex-1 pr-3">
                <Text className="text-textPrimary text-sm" numberOfLines={2}>
                  {r.name}
                </Text>
                <RowDetail year={r.year || info[r.id]?.year || 0} minor={r.minor} />
              </View>
              {r.owned && <Text style={{ color: c.success }} className="text-xs font-semibold">Owned ✓</Text>}
            </TouchableOpacity>
          ))}
          {!all && rows.length > EXPANSION_PREVIEW && (
            <TouchableOpacity
              onPress={() => setAll(true)}
              accessibilityRole="button"
              className="px-4 border-t border-border justify-center"
              style={{ minHeight: MIN_TARGET }}
            >
              <Text className="text-link text-sm font-semibold">Show all {rows.length}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}

/** "2017 · Promo or small add-on", or as much of it as is known. */
function RowDetail({ year, minor }: { year: number; minor: boolean }) {
  const text = [year > 0 ? String(year) : '', minor ? 'Promo or small add-on' : ''].filter(Boolean).join(' · ');
  return text ? <Text className="text-textMuted text-xs">{text}</Text> : null;
}

/** A small square picture, or a plain tile when there is none (yet). */
function ExpansionThumb({ uri, fallback }: { uri: string; fallback: string }) {
  const [failed, setFailed] = useState(false);
  const box = { width: EXPANSION_THUMB, height: EXPANSION_THUMB, borderRadius: 4, marginRight: 10 };
  if (!uri || failed) return <View testID="expansion-thumb-empty" style={{ ...box, backgroundColor: fallback }} />;
  return (
    <Image
      testID="expansion-thumb"
      source={{ uri }}
      style={{ ...box, backgroundColor: fallback }}
      resizeMode="cover"
      accessibilityIgnoresInvertColors
      onError={() => setFailed(true)}
    />
  );
}
