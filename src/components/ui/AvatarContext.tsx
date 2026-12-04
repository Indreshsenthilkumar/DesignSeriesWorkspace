"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

type AvatarContextValue = {
  avatarMap: Record<string, string>;
  setUserAvatar: (userId: string, url: string) => void;
};

const AvatarContext = createContext<AvatarContextValue>({
  avatarMap: {},
  setUserAvatar: () => {},
});

export function AvatarMapProvider({
  initialMap,
  children,
}: {
  initialMap: Record<string, string>;
  children: ReactNode;
}) {
  const [avatarMap, setAvatarMap] = useState<Record<string, string>>(initialMap);

  useEffect(() => {
    setAvatarMap(initialMap);
  }, [initialMap]);

  const setUserAvatar = useCallback((userId: string, url: string) => {
    setAvatarMap((prev) => {
      const next = { ...prev };
      if (url) next[userId] = url;
      else delete next[userId];
      return next;
    });
  }, []);

  return (
    <AvatarContext.Provider value={{ avatarMap, setUserAvatar }}>
      {children}
    </AvatarContext.Provider>
  );
}

export function useAvatarMap() {
  return useContext(AvatarContext);
}
