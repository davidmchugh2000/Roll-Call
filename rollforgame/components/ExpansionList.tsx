import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MIN_TARGET } from '@/components/IconButton';
import { cardShape } from '@/components/Themed';
import { mergeExpansions, type ExpansionLink } from '@/services/expansions';
import { getExpansionThumbs, thumbUri } from '@/services/expansionThumbs';
import { useAppTheme } from '@/theme/useAppTheme';
import type { GameEntry } from '@/types/bgg';

/** Rows shown before "Show all N". */
export const EXPANSION_PREVIEW = 15;
/**
 * Most pictures asked for in one lookup (two BGG requests). With "Show all"
 * the next ones are asked for once these land, and only while the page is open.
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
  const rows = useMemo(
    () => (isExpansion ? [] : mergeExpansions({ baseId, baseName, ownGames, friendGames, links })),
    [isExpansion, baseId, baseName, ownGames, friendGames, links]
  );
  // Pictures for the rows on screen that have none from a collection,
  // looked up only once the list is open.
  // Each id is asked about once per list: a lookup still running is not repeated
  // when "Show all" widens the list, and its answer is kept when it lands.
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  const wantedKey = (open ? (all ? rows : rows.slice(0, EXPANSION_PREVIEW)) : [])
    .filter((r) => !r.thumbnail && !asked.current.has(r.id))
    .slice(0, THUMB_LOOKUP_MAX)
    .map((r) => r.id)
    .join(',');
  useEffect(() => {
    if (!wantedKey) return;
    const ids = wantedKey.split(',');
    ids.forEach((id) => asked.current.add(id));
    let live = true;
    // Leaving the page (or closing the list) stops the lookup between batches.
    getExpansionThumbs(ids, { isCancelled: () => !live }).then((got) => {
      if (live && Object.keys(got).length > 0) setThumbs((prev) => ({ ...prev, ...got }));
    });
    return () => {
      live = false;
    };
  }, [wantedKey]);

  if (rows.length === 0) return null;
  const shown = all ? rows : rows.slice(0, EXPANSION_PREVIEW);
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
              <ExpansionThumb uri={thumbUri(r.thumbnail || thumbs[r.id])} fallback={c.surfaceAlt} />
              <View className="flex-1 pr-3">
                <Text className="text-textPrimary text-sm" numberOfLines={2}>
                  {r.name}
                </Text>
                {r.year > 0 && <Text className="text-textMuted text-xs">{r.year}</Text>}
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
