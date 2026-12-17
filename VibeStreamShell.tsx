import React, { useEffect, useState } from 'react';
import { AppRoute } from './types';
import { AppStoreProvider, useAppStore } from './store/AppStore';
import { HAS_BACKEND } from './lib/supabase';
import { AuthProvider, useAuth } from './features/auth/AuthProvider';
import { NewPasswordScreen } from './features/auth/NewPasswordScreen';
import { ConnectionBanner } from './lib/connection';
import { useLiveStreams, useCanGoLive } from './lib/useLiveStreams';
import { useStatus } from './lib/data';
import { useNotices } from './lib/notices';
import { ModerationProvider, useModeration } from './lib/moderation';
import { startTipCheckout } from './lib/tips';
import { Navigation } from './components/Navigation';
import { AuthScreen } from './features/auth/AuthScreen';
import { ChatsScreen } from './features/chats/ChatsScreen';
import { CallsScreen } from './features/calls/CallsScreen';
import { ProfilesScreen } from './features/profiles/ProfilesScreen';
import { StatusFeed } from './features/status/StatusFeed';
import { PublicTVHub } from './features/publictv/PublicTVHub';
import { GoLiveScreen } from './features/golive/GoLiveScreen';

const titles: Record<AppRoute, string> = {
  [AppRoute.CHATS]: 'Chats', [AppRoute.CALLS]: 'Calls', [AppRoute.PROFILES]: 'Profiles',
  [AppRoute.STATUS]: 'Status', [AppRoute.PUBLIC_TV]: 'Public TV',
};

const Screens: React.FC<{ me: string | null }> = ({ me }) => {
  const { state, dispatch } = useAppStore();
  const go = (route: AppRoute) => dispatch({ type: 'navigate', route });
  const { streams, creators } = useLiveStreams();
  const canGoLive = useCanGoLive();
  const { updates, post } = useStatus(me);
  const { blocked } = useModeration();
  const { notices, dismiss } = useNotices(me);
  const [goLive, setGoLive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Message after returning from Stripe Checkout
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('tip');
    if (!result) return;
    setNotice(result === 'success' ? 'Tip sent. Thank you for supporting this creator.' : 'Tip cancelled. You were not charged.');
    window.history.replaceState({}, '', window.location.pathname);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const tip = async (creatorId: string, amount: number) => {
    try { await startTipCheckout(creatorId, amount); } catch (e) { setNotice((e as Error).message); }
  };

  return (
    <div className="mx-auto max-w-md px-4 pb-24 pt-5">
      {notice && <p role="status" className="fixed inset-x-4 top-4 z-40 mx-auto max-w-md rounded-2xl bg-slate-800 p-3.5 text-sm shadow-lg">{notice}</p>}
      <h1 className="mb-4 text-2xl font-bold tracking-tight">{titles[state.route]}</h1>
      {state.route === AppRoute.CHATS && <ChatsScreen />}
      {state.route === AppRoute.CALLS && <CallsScreen />}
      {state.route === AppRoute.PROFILES && <ProfilesScreen />}
      {state.route === AppRoute.STATUS && (
        <StatusFeed updates={updates.filter(u => !blocked.has(u.userId))} onNavigateToTV={() => go(AppRoute.PUBLIC_TV)} onPost={HAS_BACKEND ? post : undefined} />
      )}
      {state.route === AppRoute.PUBLIC_TV && (
        <PublicTVHub
          liveStreams={streams.filter(s => !blocked.has(s.creatorId))}
          creatorProfiles={creators}
          onGoLive={canGoLive ? () => setGoLive(true) : undefined}
          selectedCategory={state.category}
          onSelectCategory={category => dispatch({ type: 'selectCategory', category })}
          onTipCreator={tip}
        />
      )}
      {goLive && <GoLiveScreen onClose={() => setGoLive(false)} />}
      {notices[0] && (
        <div role="alertdialog" aria-label="Message from the moderation team" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6">
          <div className="w-full max-w-sm rounded-3xl bg-slate-900 p-5">
            <h2 className="mb-2 text-lg font-semibold">A message from the moderation team</h2>
            <p className="mb-4 text-sm text-slate-300">{notices[0].message}</p>
            <button onClick={() => dismiss(notices[0].id)} className="w-full rounded-xl bg-cyan-300 py-3 font-semibold text-slate-950">OK</button>
          </div>
        </div>
      )}
      <Navigation active={state.route} onChange={go} />
    </div>
  );
};

const Gate: React.FC = () => {
  const { session, loading, passwordRecovery } = useAuth();
  if (loading) return null;
  if (HAS_BACKEND && passwordRecovery) return <NewPasswordScreen />;
  if (HAS_BACKEND && !session) return <AuthScreen />;
  const me = session?.user.id ?? null;
  return <ModerationProvider me={me}><Screens me={me} /></ModerationProvider>;
};

export const VibeStreamShell: React.FC = () => (
  <AuthProvider>
    <AppStoreProvider>
      <div className="vibestream-app min-h-screen bg-slate-950 font-sans text-slate-100 antialiased">
        <ConnectionBanner />
        <Gate />
      </div>
    </AppStoreProvider>
  </AuthProvider>
);

export default VibeStreamShell;
