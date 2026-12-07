import { Redirect, useLocalSearchParams } from 'expo-router';

/**
 * Old address of the game page for searched games. Every game now has one
 * page, /game/<id>; this keeps /catalog/<id> links working.
 */
export default function CatalogRedirect() {
  const { id, name, year } = useLocalSearchParams<{ id: string; name?: string; year?: string }>();
  const params: Record<string, string> = { id: String(id ?? '') };
  if (name) params.name = String(name);
  if (year) params.year = String(year);
  return <Redirect href={{ pathname: '/game/[id]', params }} />;
}
