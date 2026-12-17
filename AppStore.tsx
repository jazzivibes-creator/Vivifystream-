import React, { createContext, useContext, useReducer } from 'react';
import { AppRoute } from '../types';

// Server data lives in Supabase (see lib/data.ts). The store keeps only UI state.
interface State {
  route: AppRoute;
  category: string;
  openChatId: string | null;
}

type Action =
  | { type: 'navigate'; route: AppRoute }
  | { type: 'selectCategory'; category: string }
  | { type: 'openChat'; chatId: string | null };

const initial: State = { route: AppRoute.CHATS, category: 'All', openChatId: null };

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'navigate': return { ...s, route: a.route };
    case 'selectCategory': return { ...s, category: a.category };
    case 'openChat': return { ...s, route: AppRoute.CHATS, openChatId: a.chatId };
  }
}

const Ctx = createContext<{ state: State; dispatch: React.Dispatch<Action> } | null>(null);

export const AppStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, dispatch] = useReducer(reducer, initial);
  return <Ctx.Provider value={{ state, dispatch }}>{children}</Ctx.Provider>;
};

export const useAppStore = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppStore must be used inside AppStoreProvider');
  return v;
};
