import type { FarmGame } from './farm';
import { FarmSocialSession, LocalMockSocialProvider, LOCAL_TEST_FRIEND_CODE } from './farmSocial';
import { SupabaseSocialProvider } from './farmOnlineSocial';

export function farmSession(farm: FarmGame, catBreed: () => string) {
  const url = import.meta.env.VITE_FARM_SUPABASE_URL?.trim();
  const publishableKey = import.meta.env.VITE_FARM_SUPABASE_PUBLISHABLE_KEY?.trim();
  const online = !!(url && publishableKey);
  const provider = online ? new SupabaseSocialProvider({ url, publishableKey, catBreed })
    : new LocalMockSocialProvider({ catBreed });
  return {
    social: new FarmSocialSession(provider, farm),
    testFriendCode: online ? undefined : LOCAL_TEST_FRIEND_CODE,
  };
}
