import { useEffect, useMemo, useState } from 'react';
import { Image, Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { GameEntry } from '@/types/bgg';
import type { RollSession } from '@/services/rollPick';
import {
  EMPTY_BALLOT,
  MAX_VOTERS,
  ballotReady,
  drawShortlist,
  startingVoters,
  tallyVotes,
  tieNote,
  toggleBallot,
  voterNames,
  type Ballot,
  type VoteResult,
} from '@/services/vote';
import { useAppTheme } from '@/theme/useAppTheme';
import { Heading, cardShape, controlShape, primaryButtonShape, readableColumn } from '@/components/Themed';
import { IconButton, hitSlopFor } from '@/components/IconButton';
import { DiceIcon } from '@/components/DiceIcon';

type Phase =
  | { kind: 'setup' }
  | { kind: 'pass'; turn: number }
  | { kind: 'vote'; turn: number }
  | { kind: 'result'; result: VoteResult };

type Props = {
  visible: boolean;
  /** The Roll pool for exactly this many players. */
  poolFor: (count: number) => GameEntry[];
  /** The Roll screen's session, so the shortlist skips games already shown. */
  getSession: () => RollSession;
  onSession: (s: RollSession) => void;
  /** The Players filter: where "How many players?" starts, when set. */
  playerCount: number | null;
  onClose: () => void;
  /** "Go with it": the winner becomes the Roll screen's result; `played` also logs a play of it. */
  onChoose: (game: GameEntry, opts: { played?: boolean; players: number }) => void;
  /** Tests pass a fixed random. */
  random?: () => number;
  /** The roll style's weights, so the shortlist leans the same way as Roll. */
  weight?: (g: GameEntry) => number;
};

/**
 * "Roll 3 and vote" on one phone: how many players, three games that play
 * with that many, then each player in turn
 * hearts one and/or vetoes one; "Next player" hides the choices before the
 * phone is passed on. The winner is the most hearts among games not vetoed
 * by everyone (services/vote.ts).
 */
export function Roll3Sheet({ visible, poolFor, getSession, onSession, playerCount, onClose, onChoose, random, weight }: Props) {
  const theme = useAppTheme();
  const c = theme.colors;
  const [count, setCount] = useState(() => startingVoters(playerCount));
  const [games, setGames] = useState<GameEntry[]>([]);
  const [ballots, setBallots] = useState<Ballot[]>([]);
  const [ballot, setBallot] = useState<Ballot>(EMPTY_BALLOT);
  const [phase, setPhase] = useState<Phase>({ kind: 'setup' });

  const names = useMemo(() => voterNames(count), [count]);

  // Only worked out while the sheet is up (null: closed, or still sliding away).
  const pool = useMemo(() => (visible ? poolFor(count) : null), [visible, poolFor, count]);
  const players = `${count} ${count === 1 ? 'player' : 'players'}`;

  // Draws a fresh three for this many players ("Roll 3 again" keeps the number).
  const start = () => {
    if (!pool?.length) return;
    const drawn = drawShortlist(pool, getSession(), 3, random, weight);
    setGames(drawn.games);
    onSession(drawn.session);
    setBallots([]);
    setBallot(EMPTY_BALLOT);
    setPhase({ kind: 'vote', turn: 0 });
  };

  // Each opening asks the number of players again, starting from the Players filter.
  useEffect(() => {
    if (!visible) return;
    setCount(startingVoters(playerCount));
    setPhase({ kind: 'setup' });
    // Only on opening.
  }, [visible]);

  const nextTurn = () => {
    const all = [...ballots, ballot];
    setBallots(all);
    setBallot(EMPTY_BALLOT);
    const turn = all.length;
    if (turn >= names.length) {
      setPhase({ kind: 'result', result: tallyVotes(games.map((g) => g.bggId), all, random) });
    } else {
      setPhase({ kind: 'pass', turn });
    }
  };

  const byId = (id: string | null) => games.find((g) => g.bggId === id);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      {/* A full-screen Modal is its own native root, so it needs its own provider for real insets */}
      <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
        {/* Header */}
        <View
          style={{
            flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
            paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.border, ...readableColumn,
          }}
        >
          <Heading style={{ color: c.textPrimary, fontSize: 18 }}>Roll 3 and vote</Heading>
          <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close Roll 3">
            <Text style={{ color: c.link, fontSize: 16, fontWeight: '600' }}>Close</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={{ padding: 16, flexGrow: 1, ...readableColumn }}>
          {phase.kind === 'setup' && (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
              <Text style={{ color: c.textPrimary, fontSize: 18, fontWeight: '600' }}>How many players?</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 24 }}>
                <StepButton label="Fewer players" symbol="−" disabled={count <= 1} onPress={() => setCount((n) => n - 1)} />
                <Text
                  style={{ color: c.textPrimary, fontSize: 32, fontWeight: '700', minWidth: 48, textAlign: 'center' }}
                  accessibilityLabel={pool ? `${players}, ${pool.length} ${pool.length === 1 ? 'game' : 'games'}` : players}
                  accessibilityLiveRegion="polite"
                >
                  {count}
                </Text>
                <StepButton label="More players" symbol="+" disabled={count >= MAX_VOTERS} onPress={() => setCount((n) => n + 1)} />
              </View>
              <Text style={{ color: c.textSecondary, fontSize: 13, textAlign: 'center' }}>
                {!pool
                  ? ' '
                  : pool.length >= 2
                    ? `${pool.length} games for ${players}`
                    : `${pool.length === 1 ? 'Only 1 game' : 'No games'} for ${players} with these filters.`}
              </Text>
              <Text style={{ color: c.textMuted, fontSize: 12, textAlign: 'center' }}>
                Pass the phone around. Each player hearts one game and/or vetoes one.
              </Text>
              <PrimaryButton label="Start voting" disabled={pool !== null && pool.length < 2} onPress={start} />
            </View>
          )}

          {phase.kind === 'pass' && (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
              <Ionicons name="phone-portrait-outline" size={40} color={c.textMuted} accessibilityElementsHidden importantForAccessibility="no" />
              <Text style={{ color: c.textPrimary, fontSize: 18, fontWeight: '600', textAlign: 'center' }}>
                Pass the phone to {names[phase.turn]}
              </Text>
              <Text style={{ color: c.textMuted, fontSize: 12 }}>
                Player {phase.turn + 1} of {names.length}. Earlier votes stay hidden.
              </Text>
              <PrimaryButton label={`I'm ${names[phase.turn]}, show me`} onPress={() => setPhase({ kind: 'vote', turn: phase.turn })} />
            </View>
          )}

          {phase.kind === 'vote' && (
            <View>
              <Text style={{ color: c.textPrimary, fontSize: 18, fontWeight: '600' }} accessibilityRole="header">
                {`${names[phase.turn]}'s turn`}
              </Text>
              <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 2, marginBottom: 12 }}>
                ♥ the one you'd like, ✕ the one you'd rather not. One of each at most.
                {names.length > 1 ? ` Player ${phase.turn + 1} of ${names.length}.` : ''}
              </Text>
              {games.map((g) => (
                <CandidateRow
                  key={g.bggId}
                  game={g}
                  heart={ballot.heart === g.bggId}
                  veto={ballot.veto === g.bggId}
                  onHeart={() => setBallot((b) => toggleBallot(b, 'heart', g.bggId))}
                  onVeto={() => setBallot((b) => toggleBallot(b, 'veto', g.bggId))}
                />
              ))}
              <View style={{ marginTop: 8 }}>
                <PrimaryButton
                  label={phase.turn + 1 >= names.length ? 'See the winner' : 'Next player'}
                  disabled={!ballotReady(ballot)}
                  onPress={nextTurn}
                />
              </View>
            </View>
          )}

          {phase.kind === 'result' && (
            <ResultView
              result={phase.result}
              games={games}
              byId={byId}
              onChoose={(g, opts) => onChoose(g, { ...opts, players: count })}
              onAgain={start}
            />
          )}
        </ScrollView>
      </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

function ResultView({
  result,
  games,
  byId,
  onChoose,
  onAgain,
}: {
  result: VoteResult;
  games: GameEntry[];
  byId: (id: string | null) => GameEntry | undefined;
  onChoose: (g: GameEntry, opts?: { played?: boolean }) => void;
  onAgain: () => void;
}) {
  const theme = useAppTheme();
  const c = theme.colors;
  const winner = byId(result.winner);
  if (!winner) return null;
  const note = tieNote(result.tiedWith.map((id) => byId(id)?.title ?? id));
  return (
    <View style={{ alignItems: 'center', gap: 12 }}>
      <Text style={{ color: c.textMuted, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 1.5 }}>
        Tonight's pick
      </Text>
      {winner.image ? (
        <Image source={{ uri: winner.image }} style={{ width: 160, height: 160, borderRadius: theme.shape.radius }} resizeMode="cover" />
      ) : null}
      <Heading style={{ color: c.textPrimary, fontSize: 24, textAlign: 'center' }} accessibilityRole="header">
        {winner.title}
      </Heading>
      {note ? <Text style={{ color: c.textSecondary, fontSize: 12, textAlign: 'center' }}>{note}</Text> : null}
      {result.allOut ? (
        <Text style={{ color: c.textSecondary, fontSize: 12, textAlign: 'center' }}>Everyone vetoed it, but it was the only one.</Text>
      ) : null}

      <View style={{ alignSelf: 'stretch', ...cardShape(theme), borderColor: c.border, backgroundColor: c.surface, padding: 12, gap: 6 }}>
        {games.map((g) => {
          const t = result.tally.find((x) => x.id === g.bggId);
          if (!t) return null;
          return (
            <View
              key={g.bggId}
              style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}
              accessible
              accessibilityLabel={`${g.title}: ${t.hearts} ${t.hearts === 1 ? 'heart' : 'hearts'}, ${t.vetoes} ${t.vetoes === 1 ? 'veto' : 'vetoes'}${t.out ? ', vetoed by everyone' : ''}`}
            >
              <Text
                style={{
                  flex: 1, fontSize: 13,
                  color: g.bggId === winner.bggId ? c.textPrimary : c.textSecondary,
                  fontWeight: g.bggId === winner.bggId ? '700' : '400',
                  textDecorationLine: t.out ? 'line-through' : 'none',
                }}
                numberOfLines={1}
              >
                {g.title}
              </Text>
              <Text style={{ color: c.textMuted, fontSize: 13 }}>♥ {t.hearts} · ✕ {t.vetoes}</Text>
            </View>
          );
        })}
      </View>

      <View style={{ alignSelf: 'stretch', marginTop: 4 }}>
        <PrimaryButton label={`Go with ${winner.title}`} onPress={() => onChoose(winner)} />
      </View>
      <TouchableOpacity
        onPress={() => onChoose(winner, { played: true })}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityHint="Goes with it and logs a play"
        style={{ paddingVertical: 8 }}
      >
        <Text style={{ color: c.link, fontSize: 13, fontWeight: '600' }}>Go with it and log a play</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={onAgain} hitSlop={8} accessibilityRole="button" style={{ paddingVertical: 8 }}>
        <Text style={{ color: c.link, fontSize: 13, fontWeight: '600' }}>Roll 3 again</Text>
      </TouchableOpacity>
    </View>
  );
}

function CandidateRow({
  game,
  heart,
  veto,
  onHeart,
  onVeto,
}: {
  game: GameEntry;
  heart: boolean;
  veto: boolean;
  onHeart: () => void;
  onVeto: () => void;
}) {
  const theme = useAppTheme();
  const c = theme.colors;
  const players = game.minPlayers === game.maxPlayers ? `${game.minPlayers}p` : `${game.minPlayers}–${game.maxPlayers}p`;
  const time = game.maxPlaytime ? `${game.minPlaytime && game.minPlaytime !== game.maxPlaytime ? `${game.minPlaytime}–` : ''}${game.maxPlaytime} min` : '';
  return (
    <View
      style={{
        flexDirection: 'row', alignItems: 'center', marginBottom: 10, overflow: 'hidden',
        backgroundColor: c.surface, ...cardShape(theme),
        borderColor: heart ? c.strong : c.border,
        opacity: veto ? 0.5 : 1,
      }}
    >
      {game.image || game.thumbnail ? (
        <Image source={{ uri: game.thumbnail || game.image }} style={{ width: 72, height: 72 }} resizeMode="cover" />
      ) : (
        <View style={{ width: 72, height: 72, backgroundColor: c.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
          <DiceIcon size={28} color={c.textMuted} />
        </View>
      )}
      <View style={{ flex: 1, paddingHorizontal: 12 }}>
        <Text style={{ color: c.textPrimary, fontSize: 15, fontWeight: '600', textDecorationLine: veto ? 'line-through' : 'none' }} numberOfLines={2}>
          {game.title}
        </Text>
        <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 2 }}>{[players, time].filter(Boolean).join(' · ')}</Text>
      </View>
      <VoteToggle label={`Heart ${game.title}`} on={heart} icon={heart ? 'heart' : 'heart-outline'} color={heart ? c.primary : c.textMuted} onPress={onHeart} />
      <VoteToggle label={`Veto ${game.title}`} on={veto} icon={veto ? 'close-circle' : 'close-circle-outline'} color={veto ? c.danger : c.textMuted} onPress={onVeto} />
    </View>
  );
}

function VoteToggle({
  label,
  on,
  icon,
  color,
  onPress,
}: {
  label: string;
  on: boolean;
  icon: 'heart' | 'heart-outline' | 'close-circle' | 'close-circle-outline';
  color: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      hitSlop={hitSlopFor(32)}
      style={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: 4 }}
    >
      <Ionicons name={icon} size={26} color={color} />
    </TouchableOpacity>
  );
}

function StepButton({ label, symbol, disabled, onPress }: { label: string; symbol: string; disabled: boolean; onPress: () => void }) {
  const theme = useAppTheme();
  const c = theme.colors;
  return (
    <IconButton
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      size={44}
      style={{ ...controlShape(theme), borderColor: c.border, backgroundColor: c.surface, opacity: disabled ? 0.4 : 1 }}
    >
      <Text style={{ color: c.textPrimary, fontSize: 22, fontWeight: '600' }}>{symbol}</Text>
    </IconButton>
  );
}

function PrimaryButton({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  const theme = useAppTheme();
  const c = theme.colors;
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={[
        { alignSelf: 'stretch', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 24, minHeight: 44 },
        disabled
          ? [controlShape(theme), { backgroundColor: c.surface, borderColor: c.border }]
          : [primaryButtonShape(theme), { backgroundColor: c.primary }],
      ]}
    >
      <Text style={{ color: disabled ? c.textMuted : c.onPrimary, fontSize: 16, fontWeight: '700' }}>{label}</Text>
    </TouchableOpacity>
  );
}
