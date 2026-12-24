import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  FarmSnapshot, FriendSummary, MyFarmSnapshot, PlayerProfile, SocialActionResult,
  SocialEventLog, SocialProvider, SocialReward, SocialStanding,
} from './farmSocial';

interface OnlineOptions {
  url?: string;
  publishableKey?: string;
  catBreed: () => string;
  client?: SupabaseClient;
}

export class SupabaseSocialProvider implements SocialProvider {
  private readonly client: SupabaseClient;
  private authTask: Promise<void> | null = null;

  constructor(private readonly options: OnlineOptions) {
    if (!options.client && (!options.url || !options.publishableKey)) {
      throw new Error('请同时配置好友服务地址和客户端发布密钥');
    }
    this.client = options.client ?? createClient(options.url!, options.publishableKey!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false,
        storageKey: 'kurocat-farm-supabase-auth-' + new URL(options.url!).hostname },
    });
  }

  private async ensureAuth(): Promise<void> {
    if (!this.authTask) {
      this.authTask = (async () => {
        const { data: existing, error: readError } = await this.client.auth.getSession();
        if (readError) throw new Error(`好友登录失败：${readError.message}`);
        if (existing.session) return;
        const { error } = await this.client.auth.signInAnonymously();
        if (error) throw new Error(`匿名登录失败：${error.message}。请在 Supabase 启用匿名登录`);
      })().catch(error => {
        this.authTask = null;
        throw error;
      });
    }
    await this.authTask;
  }

  private async rpc<T>(op: string, payload: Record<string, unknown> = {}): Promise<T> {
    await this.ensureAuth();
    const { data, error } = await this.client.rpc('kuro_api', { op, payload });
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883') {
        throw new Error('好友服务数据库尚未初始化，请先执行项目中的 Supabase 迁移');
      }
      throw new Error(error.message);
    }
    if (data && typeof data === 'object' && !Array.isArray(data) && 'error' in data) {
      throw new Error(String(data.error));
    }
    return data as T;
  }

  getProfile(): Promise<PlayerProfile> {
    return this.rpc('profile', { catBreed: this.options.catBreed() });
  }

  updateNickname(name: string): Promise<PlayerProfile> {
    return this.rpc('name', { name });
  }

  async addFriendByCode(code: string): Promise<FriendSummary> {
    const { friendId } = await this.rpc<{ friendId: string }>('add', { code });
    const snapshot = await this.visitFriendFarm(friendId);
    return {
      profile: snapshot.owner, themeId: snapshot.themeId,
      stealablePlots: snapshot.plots.filter(plot => plot.canSteal).length,
      waterablePlots: snapshot.plots.filter(plot => plot.canWater).length,
    };
  }

  async removeFriend(friendId: string): Promise<void> {
    await this.rpc('remove', { friendId });
  }

  listFriends(): Promise<readonly FriendSummary[]> { return this.rpc('list'); }
  getLeaderboard(): Promise<readonly SocialStanding[]> { return this.rpc('leaderboard'); }
  visitFriendFarm(friendId: string): Promise<FarmSnapshot> { return this.rpc('visit', { friendId }); }
  waterFriendPlot(friendId: string, key: string): Promise<SocialActionResult> {
    return this.rpc('water', { friendId, key });
  }
  stealFriendPlot(friendId: string, key: string): Promise<SocialActionResult> {
    return this.rpc('steal', { friendId, key });
  }
  syncMySnapshot(snapshot: MyFarmSnapshot): Promise<readonly SocialReward[]> {
    return this.rpc('sync', { snapshot });
  }
  getLogs(): Promise<readonly SocialEventLog[]> { return this.rpc('logs'); }
}
