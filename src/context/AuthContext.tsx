import React, {
  createContext,
  useContext,
  useState,
  useCallback,
} from 'react';

export interface User {
  id: number;
  email: string;
  name: string;
  role: 'admin' | 'user';
  avatarUrl?: string;
  preferences: {
    preferredContentType?: 'movie' | 'series' | 'tv';
    favorites?: string[];
    recentChannels?: string[];
    videoFitMode?: string;
    lastSelectedCategory?: Record<string, string>;
    lastSelectedCategoryTitle?: Record<string, string>;
    recentCategories?: Record<string, string[]>;
    pinnedCategories?: Record<string, string[]>;
  };
}

interface AuthContextType {
  token: string | null;
  refreshToken: string | null;
  user: User | null;
  loading: boolean;
  loginWithGoogle: (idToken: string) => Promise<void>;
  loginWithCredentials: (email: string, password: string) => Promise<void>;
  logout: () => void;
  updatePreferences: (
    newPrefs: Partial<User['preferences']>
  ) => Promise<User['preferences']>;
  syncProgress: (
    mediaId: string,
    progress: number,
    completed: boolean
  ) => Promise<void>;
  isLoggedIn: boolean;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Demo user for testing (bypasses sign-in/sign-up)
const DEMO_USER: User = {
  id: 1,
  email: 'demo@stalker.test',
  name: 'Demo User',
  role: 'user',
  preferences: {},
};

const DEMO_JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6MSwiZW1haWwiOiJkZW1vQHN0YWxrZXIudGVzdCIsIm5hbWUiOiJEZW1vIFVzZXIiLCJyb2xlIjoidXNlciIsImV4cCI6MTgxMjUxNDAxNn0.QXf4L5mH73-Y8voW4CPzOc69dR-D2UaUwMectbz8ys0';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [token] = useState<string | null>(() => {
    const stored = localStorage.getItem('auth_token');
    if (!stored) localStorage.setItem('auth_token', DEMO_JWT);
    return stored || DEMO_JWT;
  });
  const [refreshToken] = useState<string | null>(() => {
    const stored = localStorage.getItem('refresh_token');
    if (!stored) localStorage.setItem('refresh_token', 'demo-refresh-token');
    return stored || 'demo-refresh-token';
  });
  const [user] = useState<User>(DEMO_USER);
  const [loading] = useState(false);

  const refreshProfile = useCallback(async () => {}, []);

  const loginWithGoogle = async () => {};

  const loginWithCredentials = async () => {};

  const logout = useCallback(() => {
    localStorage.removeItem('auth_token');
    localStorage.removeItem('refresh_token');
    window.location.hash = '/home';
  }, []);

  const updatePreferences = async (_: Partial<User['preferences']>) => {
    return user?.preferences || {};
  };

  const syncProgress = async () => {};

  return (
    <AuthContext.Provider
      value={{
        token,
        refreshToken,
        user,
        loading,
        loginWithGoogle,
        loginWithCredentials,
        logout,
        updatePreferences,
        syncProgress,
        isLoggedIn: !!token,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
