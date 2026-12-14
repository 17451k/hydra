import {
  DefaultTheme,
  InitialState,
  NavigationContainer,
  NavigationContainerRef,
} from "@react-navigation/native";
import * as Application from "expo-application";
import {
  PropsWithChildren,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AppState, Platform } from "react-native";

import { AccountContext } from "./AccountContext";
import { StackParamsList } from "../app/stack";
import KeyStore from "../utils/KeyStore";
import RedditURL from "../utils/RedditURL";
import { PageTypeToNavName } from "../utils/PageTypeToNavName";
import { ThemeContext } from "./SettingsContexts/ThemeContext";

export const INITIAL_TAB_STORAGE_KEY = "initialTab";
export const STARTUP_URL_STORAGE_KEY = "startupURL";

export const STARTUP_URL_DEFAULT = "https://www.reddit.com/";

export const TabIndices = {
  Posts: 0,
  Inbox: 1,
  Account: 2,
  Search: 3,
  Settings: 4,
};

let startupURL =
  KeyStore.getString(STARTUP_URL_STORAGE_KEY) || STARTUP_URL_DEFAULT;
let navName = "Home";
try {
  const redditURL = new RedditURL(startupURL);
  navName = PageTypeToNavName[redditURL.getPageType()];
} catch (_e) {
  startupURL = STARTUP_URL_DEFAULT;
}

const initialTabName = KeyStore.getString(INITIAL_TAB_STORAGE_KEY);
const initialTabIndex =
  TabIndices[initialTabName as keyof typeof TabIndices] ?? 0;

const INITIAL_STATE = {
  index: initialTabIndex,
  routes: [
    {
      name: "Posts",
      state: {
        type: "stack",
        routes: [
          {
            name: "Subreddits",
          },
          {
            name: navName,
            params: {
              url: new RedditURL(startupURL).applyPreferredSorts().toString(),
            },
          },
        ],
      },
    },
    {
      name: "Inbox",
      state: {
        type: "stack",
        routes: [
          {
            name: "InboxPage",
          },
        ],
      },
    },
    {
      name: "Account",
      state: {
        type: "stack",
        routes: [
          {
            name: "Accounts",
            params: { url: "hydra://accounts" },
          },
        ],
      },
    },
    {
      name: "Search",
      state: {
        type: "stack",
        routes: [
          {
            name: "SearchPage",
          },
        ],
      },
    },
    {
      name: "Settings",
      state: {
        type: "stack",
        routes: [
          {
            name: "SettingsPage",
            params: { url: "hydra://settings" },
          },
        ],
      },
    },
  ],
};

const SAVED_STATE_STORAGE_KEY = "savedNavigationState";
const SAVED_STATE_MAX_AGE_MS = 1000 * 60 * 60 * 48;
// A different build may have different routes, so its saved state is dropped.
const APP_BUILD = `${Application.nativeApplicationVersion}-${Application.nativeBuildVersion}`;

/**
 * Android kills the app in the background to reclaim memory. Saving the
 * navigation state lets the next launch reopen the same pages instead of
 * starting over. A state older than two days is treated as a fresh launch.
 */
const saveNavigationState = (state: InitialState | undefined) => {
  if (Platform.OS !== "android" || !state) return;
  KeyStore.set(
    SAVED_STATE_STORAGE_KEY,
    JSON.stringify({ build: APP_BUILD, savedAt: Date.now(), state }),
  );
};

const loadNavigationState = (): InitialState | null => {
  if (Platform.OS !== "android") return null;
  try {
    const stored = KeyStore.getString(SAVED_STATE_STORAGE_KEY);
    if (!stored) return null;
    // If a restored page crashes at startup, the next launch starts fresh.
    KeyStore.remove(SAVED_STATE_STORAGE_KEY);
    const { build, savedAt, state } = JSON.parse(stored);
    const tabNames = INITIAL_STATE.routes.map((route) => route.name);
    if (
      build !== APP_BUILD ||
      Date.now() - savedAt > SAVED_STATE_MAX_AGE_MS ||
      !Array.isArray(state?.routes) ||
      state.routes.length !== tabNames.length ||
      state.routes.some(
        (route: { name?: string }, i: number) => route?.name !== tabNames[i],
      )
    ) {
      return null;
    }
    return state;
  } catch (_e) {
    return null;
  }
};

const STARTUP_STATE = loadNavigationState() ?? INITIAL_STATE;

export default function NavigationProvider({ children }: PropsWithChildren) {
  const { theme } = useContext(ThemeContext);
  const { currentUser, loginInitialized } = useContext(AccountContext);
  const navigation = useRef<NavigationContainerRef<StackParamsList>>(null);
  const [navigationReady, setNavigationReady] = useState(false);

  const setAccountTab = () => {
    if (!navigation.current) return;
    const newRoute = currentUser
      ? {
          key: `UserPage-${currentUser?.userName}`,
          name: "UserPage",
          params: {
            url: `https://www.reddit.com/user/${currentUser?.userName}`,
          },
        }
      : {
          key: `Accounts`,
          name: "Accounts",
          params: { url: "hydra://accounts" },
        };
    const currentState = navigation.current.getState();
    const updatedRoutes = currentState.routes.map((route) => {
      if (route.name === "Account") {
        return {
          ...route,
          state: {
            ...route.state,
            index: 0,
            routes: [newRoute],
          },
        };
      }
      return route;
    });
    const updatedState = {
      ...currentState,
      routes: updatedRoutes,
    };
    navigation.current?.reset(updatedState);
  };

  useEffect(() => {
    if (navigationReady && loginInitialized) {
      setAccountTab();
    }
  }, [currentUser, navigationReady, loginInitialized]);

  useEffect(() => {
    // Refreshes the saved time, so reading one page for a long time doesn't
    // make the state look old.
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        saveNavigationState(navigation.current?.getRootState());
      }
    });
    return () => subscription.remove();
  }, []);

  return (
    <NavigationContainer
      ref={navigation}
      initialState={STARTUP_STATE}
      onStateChange={saveNavigationState}
      theme={{
        ...DefaultTheme,
        dark: theme.systemModeStyle === "dark",
        // Native tabs paint their containers and Android bar from these
        colors: {
          ...DefaultTheme.colors,
          primary: theme.iconPrimary as string,
          background: theme.background as string,
          card: theme.background as string,
          text: theme.text as string,
          border: theme.divider as string,
        },
      }}
      onReady={() => {
        setNavigationReady(true);
      }}
    >
      {children}
    </NavigationContainer>
  );
}
