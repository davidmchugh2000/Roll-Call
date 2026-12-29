import { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  Image,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { formatAge } from '@/services/deviceCache';
import { PoweredByBgg } from '@/components/PoweredByBgg';
import { Toggle } from '@/components/Toggle';
import { thumbUri } from '@/services/expansionThumbs';
import { loadCollection, normalizeUsername } from '@/services/cache';
import { dataEpoch, isCurrentEpoch } from '@/services/dataEpoch';
import { useRouter } from 'expo-router';
import { useSettingsStore } from '@/stores/settingsStore';
import { useBggPlaysStore } from '@/stores/bggPlaysStore';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { AppearancePicker } from '@/components/AppearancePicker';
import { BackupSection } from '@/components/BackupSection';
import { Chip } from '@/components/Chip';
import { StepSlider } from '@/components/StepSlider';
import { ROLL_STYLES } from '@/services/rollStyle';
import { getCatalogGame } from '@/services/search';
import { useAppTheme } from '@/theme/useAppTheme';
import { Heading, cardShape, controlShape, primaryButtonShape, readableColumn } from '@/components/Themed';
import { PRIVACY_POLICY_URL } from '@/services/links';
import { DELETE_ALL_MESSAGE, deleteAllMyData } from '@/stores/deleteAllData';
import { DiceIcon } from '@/components/DiceIcon';

export default function SettingsScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const privacyUrl = PRIVACY_POLICY_URL;
  const bggUsername = useSettingsStore((s) => s.bggUsername);
  const notRecommendedThreshold = useSettingsStore((s) => s.notRecommendedThreshold);
  const setBggUsername = useSettingsStore((s) => s.setBggUsername);
  const setNotRecommendedThreshold = useSettingsStore((s) => s.setNotRecommendedThreshold);
  const dealPriceMode = useSettingsStore((s) => s.dealPriceMode);
  const rollStyle = useSettingsStore((s) => s.rollStyle);
  const setRollStyle = useSettingsStore((s) => s.setRollStyle);
  const setDealPriceMode = useSettingsStore((s) => s.setDealPriceMode);
  const dealsLocalOnly = useSettingsStore((s) => s.dealsLocalOnly);
  const setDealsLocalOnly = useSettingsStore((s) => s.setDealsLocalOnly);
  const showCollectionWorth = useSettingsStore((s) => s.showCollectionWorth);
  const setShowCollectionWorth = useSettingsStore((s) => s.setShowCollectionWorth);
  const showWishlist = useSettingsStore((s) => s.showWishlist);
  const setShowWishlist = useSettingsStore((s) => s.setShowWishlist);
  const useBggPlays = useSettingsStore((s) => s.useBggPlays);
  const setUseBggPlays = useSettingsStore((s) => s.setUseBggPlays);
  const refreshPlays = useBggPlaysStore((s) => s.refresh);

  const fetchStatus = useCollectionStore((s) => s.fetchStatus);
  const syncCollection = useCollectionStore((s) => s.syncCollection);
  const lastUpdated = useCollectionStore((s) => s.lastUpdated);
  const errorMessage = useCollectionStore((s) => s.errorMessage);
  const blacklistedIds = useCollectionStore((s) => s.blacklistedIds);
  const blacklistedGames = useCollectionStore((s) => s.blacklistedGames);
  const unblacklistGame = useCollectionStore((s) => s.unblacklistGame);
  const removedIds = useCollectionStore((s) => s.removedIds);
  const removedGames = useCollectionStore((s) => s.removedGames);
  const restoreRemovedGames = useCollectionStore((s) => s.restoreRemovedGames);
  // Hidden now, or removed with an earlier version's "Remove".
  const hiddenIds = [...new Set([...blacklistedIds, ...removedIds])];
  const restoreHidden = (ids: string[]) => {
    ids.filter((id) => blacklistedIds.includes(id)).forEach((id) => unblacklistGame(id));
    const removed = ids.filter((id) => removedIds.includes(id));
    if (removed.length) restoreRemovedGames(removed);
  };

  const removedFriendGames = useFriendsStore((s) => s.removedFriendGames);
  const restoreFriendGame = useFriendsStore((s) => s.restoreFriendGame);

  const allRemovedFriendEntries = Object.entries(removedFriendGames).flatMap(
    ([username, games]) => games.map((g) => ({ username, game: g }))
  );

  const [usernameInput, setUsernameInput] = useState(bggUsername);
  // A restored copy can bring another username while this tab stays open.
  useEffect(() => {
    if (bggUsername) setUsernameInput(bggUsername);
  }, [bggUsername]);
  const [hiddenExpanded, setHiddenExpanded] = useState(false);
  const [hiddenFriendExpanded, setHiddenFriendExpanded] = useState(false);

  // Why the username typed wasn't taken over; the current one stays in use.
  const [usernameError, setUsernameError] = useState<string | null>(null);

  const handleSaveAccount = async () => {
    const trimmedUser = usernameInput.trim();
    if (!trimmedUser) return;
    setUsernameError(null);
    // With games on screen, a new username is loaded first and only taken
    // over once BGG has sent its collection, so a typo can't replace them.
    const { games, dropSyncs } = useCollectionStore.getState();
    const isNew = !!bggUsername && normalizeUsername(trimmedUser) !== normalizeUsername(bggUsername);
    if (isNew && games.length > 0 && !(await loadCollection(trimmedUser))) {
      const epoch = dataEpoch();
      await syncCollection(trimmedUser, true);
      const known = await loadCollection(trimmedUser);
      if (!isCurrentEpoch(epoch)) return;
      if (!known) {
        const why = useCollectionStore.getState().errorMessage ?? "Couldn't load that collection.";
        setUsernameError(`${why} Still using ${bggUsername}.`);
        dropSyncs();
        return;
      }
      // The root layout shows the collection just saved.
      setBggUsername(trimmedUser);
      return;
    }
    setBggUsername(trimmedUser);
    // The root layout also starts a sync when the username changes; the
    // store joins the two into one request.
    syncCollection(trimmedUser, true);
  };

  const handleForceSync = () => {
    Alert.alert(
      'Force sync',
      'Re-fetches your collection from BGG now. Your enabled/disabled states are kept.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sync',
          onPress: async () => {
            await syncCollection(bggUsername, true);
            void refreshPlays(true);
          },
        },
      ]
    );
  };

  // A sync running now (or starting while the Alert is open) is cancelled by
  // the delete itself, so there is no need to wait for it.
  const handleDeleteAll = () => {
    Alert.alert('Delete all my data?', DELETE_ALL_MESSAGE, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteAllMyData();
          } catch {
            Alert.alert("Couldn't delete everything", 'Something went wrong. Try again.');
            return;
          }
          setUsernameInput('');
          // Roll shows first-run setup when there is no username.
          router.replace('/');
        },
      },
    ]);
  };

  const lastUpdatedText = lastUpdated
    ? `Last synced ${formatAge(lastUpdated)}`
    : 'Never synced';

  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView contentContainerStyle={{ paddingBottom: 40, ...readableColumn }}>
        <View className="px-4 pt-6">
          <Heading className="text-textPrimary text-2xl mb-6">Settings</Heading>

          {/* Appearance */}
          <SectionHeader title="Appearance" />
          <View className="mb-6">
            <AppearancePicker />
          </View>

          {/* BGG Account section */}
          <SectionHeader title="BoardGameGeek account" />
          <View className="bg-surface p-4 border-border mb-6" style={cardShape(theme)}>
            <Text className="text-textSecondary text-sm mb-2">BGG username</Text>
            <TextInput
              className="bg-background text-textPrimary px-4 py-3 border-border mb-3"
              style={controlShape(theme)}
              placeholder="your-bgg-username"
              placeholderTextColor={theme.colors.textMuted}
              value={usernameInput}
              onChangeText={setUsernameInput}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TouchableOpacity
              className="bg-primary px-4 py-3 items-center"
              style={primaryButtonShape(theme)}
              onPress={handleSaveAccount}
              disabled={fetchStatus === 'loading'}
              accessibilityRole="button"
            >
              <Text className="text-onPrimary font-semibold">
                {fetchStatus === 'loading' ? 'Syncing…' : 'Save & sync'}
              </Text>
            </TouchableOpacity>
            <Text className="text-textMuted text-xs mt-2">{lastUpdatedText}</Text>
            {usernameError || (fetchStatus === 'error' && errorMessage) ? (
              <Text className="text-danger text-xs mt-1" accessibilityLiveRegion="polite">{usernameError ?? errorMessage}</Text>
            ) : null}
            <View className="flex-row items-center justify-between mt-4 pt-4 border-t border-border">
              <View className="flex-1 pr-3">
                <Text className="text-textPrimary font-semibold">Show wishlist</Text>
                <Text className="text-textMuted text-xs mt-0.5">
                  Adds a gift button to the Collection tab that opens your BGG wishlist, and tags those games in Search.
                </Text>
              </View>
              <Toggle
                value={showWishlist}
                onValueChange={() => setShowWishlist(!showWishlist)}
                accessibilityLabel="Show wishlist"
              />
            </View>
            <View className="flex-row items-center justify-between mt-4 pt-4 border-t border-border">
              <View className="flex-1 pr-3">
                <Text className="text-textPrimary font-semibold">Use my BGG plays</Text>
                <Text className="text-textMuted text-xs mt-0.5">
                  Counts plays you logged on BGG too. A play in both places counts once.
                </Text>
              </View>
              <Toggle
                value={useBggPlays}
                onValueChange={() => {
                  setUseBggPlays(!useBggPlays);
                  void refreshPlays();
                }}
                accessibilityLabel="Use my BGG plays"
              />
            </View>
          </View>

          {/* Roll settings */}
          <SectionHeader title="Roll settings" />
          <View className="bg-surface p-4 border-border mb-6" style={cardShape(theme)}>
            <Text className="text-textSecondary text-sm mb-1">
              Skip games people dislike at your player count: <Text className="text-textPrimary font-semibold">{notRecommendedThreshold}%</Text>
            </Text>
            <Text className="text-textMuted text-xs mb-4">
              A game is left out when {notRecommendedThreshold}% or more BGG voters say not to play it with that many.
            </Text>
            <StepSlider
              value={notRecommendedThreshold}
              min={20}
              max={60}
              step={5}
              onChange={setNotRecommendedThreshold}
              label="Skip games people dislike at your player count"
              valueText={`${notRecommendedThreshold}%`}
              testID="threshold-slider"
            />
            <View className="flex-row justify-between mt-1">
              <Text className="text-textMuted text-xs">20%</Text>
              <Text className="text-textMuted text-xs">60%</Text>
            </View>

            <View className="mt-4 pt-4 border-t border-border">
              <Text className="text-textSecondary text-sm mb-2">Roll style</Text>
              <View className="flex-row flex-wrap mb-2" style={{ gap: 6 }} accessibilityRole="radiogroup">
                {ROLL_STYLES.map((style) => (
                  <Chip
                    key={style.key}
                    role="radio"
                    size="sm"
                    label={style.label}
                    selected={rollStyle === style.key}
                    accessibilityLabel={`Roll style: ${style.label}`}
                    onPress={() => setRollStyle(style.key)}
                  />
                ))}
              </View>
              <Text className="text-textMuted text-xs">
                {ROLL_STYLES.find((st) => st.key === rollStyle)?.about}
              </Text>
            </View>
          </View>

          {/* Deals */}
          <SectionHeader title="Deals" />
          <View className="bg-surface p-4 border-border mb-6" style={cardShape(theme)}>
            <View className="flex-row items-center justify-between">
              <View className="flex-1 pr-3">
                <Text className="text-textPrimary font-semibold">Prices include shipping</Text>
                <Text className="text-textMuted text-xs mt-0.5">
                  {dealPriceMode === 'withShipping'
                    ? 'Deals show the total with shipping, and rank by it. Stores with unknown shipping come last.'
                    : 'Deals show the product price alone, and rank by it. The total with shipping is shown underneath. Stores with unknown shipping come last.'}
                </Text>
              </View>
              <Toggle
                value={dealPriceMode === 'withShipping'}
                onValueChange={() => setDealPriceMode(dealPriceMode === 'withShipping' ? 'withoutShipping' : 'withShipping')}
                accessibilityLabel="Prices include shipping"
              />
            </View>
            <View className="flex-row items-center justify-between mt-4 pt-4 border-t border-border">
              <View className="flex-1 pr-3">
                <Text className="text-textPrimary font-semibold">Only stores in my country</Text>
                <Text className="text-textMuted text-xs mt-0.5">
                  {dealsLocalOnly
                    ? 'Deals skip stores abroad. A link on the game page can show them.'
                    : 'Deals include stores abroad, after the ones in your country.'}
                </Text>
              </View>
              <Toggle
                value={dealsLocalOnly}
                onValueChange={() => setDealsLocalOnly(!dealsLocalOnly)}
                accessibilityLabel="Only stores in my country"
              />
            </View>
            <View className="flex-row items-center justify-between mt-4 pt-4 border-t border-border">
              <View className="flex-1 pr-3">
                <Text className="text-textPrimary font-semibold">Show collection worth</Text>
                <Text className="text-textMuted text-xs mt-0.5">
                  Estimated from today's cheapest new price for each game you own.
                </Text>
              </View>
              <Toggle
                value={showCollectionWorth}
                onValueChange={() => setShowCollectionWorth(!showCollectionWorth)}
                accessibilityLabel="Show collection worth"
              />
            </View>
          </View>

          {/* Data section */}
          <SectionHeader title="Data" />
          <View className="bg-surface p-4 border-border mb-6" style={cardShape(theme)}>
            <TouchableOpacity
              className="flex-row items-center justify-between"
              onPress={handleForceSync}
              disabled={fetchStatus === 'loading' || !bggUsername}
              accessibilityRole="button"
            >
              <View>
                <Text className="text-textPrimary font-semibold">Force sync collection</Text>
                <Text className="text-textMuted text-xs mt-0.5">
                  {bggUsername ? 'Re-fetch your collection from BGG now' : 'Needs a BGG username'}
                </Text>
              </View>
              <Text className="text-link text-sm font-semibold">
                {fetchStatus === 'loading' ? 'Syncing…' : bggUsername ? 'Sync' : ''}
              </Text>
            </TouchableOpacity>
          </View>

          <SectionHeader title="Backup" />
          <BackupSection />

          {/* Hidden games section */}
          {hiddenIds.length > 0 && (
            <>
              <TouchableOpacity
                onPress={() => setHiddenExpanded((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ expanded: hiddenExpanded }}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, paddingVertical: 10, paddingHorizontal: 4 }}
              >
                <Text style={{ color: theme.colors.textMuted, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 1 }}>
                  Hidden games ({hiddenIds.length})
                </Text>
                <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>{hiddenExpanded ? '▲' : '▼'}</Text>
              </TouchableOpacity>
              {hiddenExpanded && (
              <View className="bg-surface p-4 border-border mb-6" style={cardShape(theme)}>
                <Text className="text-textSecondary text-sm mb-3">
                  These games stay out of your collection and rolls, even after a sync, until you restore them.
                </Text>
                {hiddenIds.map((id) => {
                  const info = blacklistedGames[id] ?? removedGames[id];
                  const title = info?.title ?? getCatalogGame(id)?.name ?? `Game ${id}`;
                  const uri = thumbUri(info?.thumbnail);
                  return (
                    <View
                      key={id}
                      style={{
                        flexDirection: 'row', alignItems: 'center',
                        paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.colors.border,
                      }}
                    >
                      {uri ? (
                        <Image source={{ uri }} style={{ width: 40, height: 40, borderRadius: 6, marginRight: 10 }} resizeMode="cover" />
                      ) : (
                        <View style={{ width: 40, height: 40, borderRadius: 6, backgroundColor: theme.colors.surfaceAlt, marginRight: 10, alignItems: 'center', justifyContent: 'center' }}>
                          <DiceIcon size={22} color={theme.colors.textMuted} />
                        </View>
                      )}
                      <Text className="text-textSecondary text-sm flex-1" numberOfLines={1}>
                        {title}
                      </Text>
                      <TouchableOpacity
                        onPress={() => restoreHidden([id])}
                        accessibilityRole="button"
                        accessibilityLabel={`Restore ${title}`}
                        style={{ paddingHorizontal: 12, paddingVertical: 6, ...controlShape(theme), borderColor: theme.colors.border, marginLeft: 8 }}
                      >
                        <Text className="text-link text-xs font-semibold">Restore</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
                <TouchableOpacity
                  className="mt-4 items-center"
                  accessibilityRole="button"
                  onPress={() => {
                    Alert.alert(
                      'Restore all hidden games',
                      'Bring every hidden game back to your collection?',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Restore all',
                          onPress: () => restoreHidden(hiddenIds),
                        },
                      ]
                    );
                  }}
                >
                  <Text className="text-link text-sm font-semibold">Restore all hidden games</Text>
                </TouchableOpacity>
              </View>
              )}
            </>
          )}

          {/* Hidden friend games section */}
          {allRemovedFriendEntries.length > 0 && (
            <>
              <TouchableOpacity
                onPress={() => setHiddenFriendExpanded((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ expanded: hiddenFriendExpanded }}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, paddingVertical: 10, paddingHorizontal: 4 }}
              >
                <Text style={{ color: theme.colors.textMuted, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 1 }}>
                  Hidden friend games ({allRemovedFriendEntries.length})
                </Text>
                <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>{hiddenFriendExpanded ? '▲' : '▼'}</Text>
              </TouchableOpacity>
              {hiddenFriendExpanded && (
              <View className="bg-surface p-4 border-border mb-6" style={cardShape(theme)}>
                <Text className="text-textSecondary text-sm mb-3">
                  These games stay out of your friends' collections, even after a sync, until you restore them.
                </Text>
                {allRemovedFriendEntries.map(({ username, game }) => {
                  const uri = thumbUri(game.thumbnail);
                  return (
                    <View
                      key={`${username}-${game.bggId}`}
                      style={{
                        flexDirection: 'row', alignItems: 'center',
                        paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.colors.border,
                      }}
                    >
                      {uri ? (
                        <Image source={{ uri }} style={{ width: 40, height: 40, borderRadius: 6, marginRight: 10 }} resizeMode="cover" />
                      ) : (
                        <View style={{ width: 40, height: 40, borderRadius: 6, backgroundColor: theme.colors.surfaceAlt, marginRight: 10, alignItems: 'center', justifyContent: 'center' }}>
                          <DiceIcon size={22} color={theme.colors.textMuted} />
                        </View>
                      )}
                      <View style={{ flex: 1 }}>
                        <Text className="text-textSecondary text-sm" numberOfLines={1}>{game.title}</Text>
                        <Text className="text-textMuted text-xs">{username}</Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => restoreFriendGame(username, game.bggId)}
                        accessibilityRole="button"
                        accessibilityLabel={`Restore ${game.title}`}
                        style={{ paddingHorizontal: 12, paddingVertical: 6, ...controlShape(theme), borderColor: theme.colors.border, marginLeft: 8 }}
                      >
                        <Text className="text-link text-xs font-semibold">Restore</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
                <TouchableOpacity
                  className="mt-4 items-center"
                  accessibilityRole="button"
                  onPress={() => {
                    Alert.alert(
                      'Restore all friend games',
                      "Bring every hidden game back to your friends' collections?",
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Restore all',
                          onPress: () =>
                            allRemovedFriendEntries.forEach(({ username, game }) =>
                              restoreFriendGame(username, game.bggId)
                            ),
                        },
                      ]
                    );
                  }}
                >
                  <Text className="text-link text-sm font-semibold">Restore all</Text>
                </TouchableOpacity>
              </View>
              )}
            </>
          )}

          {/* About section */}
          <SectionHeader title="About" />
          <View className="bg-surface p-4 border-border" style={cardShape(theme)}>
            <Text className="text-textSecondary text-sm">A small passion project — because my buddies and I can never decide on a game.</Text>
            <Text className="text-textSecondary text-sm mt-2">Roll For Game v{Constants.expoConfig?.version ?? '1.0.0'}</Text>
            {privacyUrl ? (
              <TouchableOpacity
                className="mt-3 self-start"
                hitSlop={8}
                accessibilityRole="link"
                onPress={() => Linking.openURL(privacyUrl).catch(() => undefined)}
              >
                <Text className="text-link text-sm font-semibold">Privacy policy</Text>
              </TouchableOpacity>
            ) : (
              // Not hosted yet (release blocker, see services/links.ts): no dead link.
              <Text className="text-textMuted text-sm mt-3" accessibilityState={{ disabled: true }}>
                Privacy policy (coming soon)
              </Text>
            )}
            {/* Light backdrop so the navy logo stays legible on dark themes (review M15). */}
            <View className="mt-2">
              <PoweredByBgg width={160} />
            </View>
          </View>

          {/* Delete everything: last, away from the rest */}
          <TouchableOpacity
            className="mt-8 py-3 items-center"
            onPress={handleDeleteAll}
            accessibilityRole="button"
            accessibilityHint="Asks first, then removes everything this app saved on this phone"
          >
            <Text className="text-danger text-sm font-semibold">Delete all my data</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function SectionHeader({ title }: { title: string }) {
  return (
    <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-2 ml-1">
      {title}
    </Text>
  );
}
