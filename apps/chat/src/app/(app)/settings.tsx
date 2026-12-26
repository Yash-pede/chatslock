import { Linking, Pressable, ScrollView, View } from "react-native"
import { useRouter } from "expo-router"
import {
  Bug,
  ChevronRight,
  Info,
  Lock,
  Moon,
  Sun,
  Trash2,
  type LucideIcon,
} from "lucide-react-native"
import {
  SafeArea,
  Separator,
  SettingsCard,
  SettingsLinkRow,
  SettingsSectionLabel,
  SettingsSwitchRow,
  Text,
  useThemeColors,
} from "@repo/ui"
import Constants from "expo-constants"
import { useSettings, type ThemePreference } from "@/context/SettingsContext"
import { useUser } from "@/context/profile/ProfileContext"
import { UserAvatar } from "@/components/user-avatar"
import { deleteAccountUrl } from "@/lib/links"

const APP_VERSION = Constants.expoConfig?.version ?? "1.0.0"

const THEME_OPTIONS: { key: ThemePreference; label: string; icon: LucideIcon }[] = [
  { key: "light", label: "Light", icon: Sun },
  { key: "dark", label: "Dark", icon: Moon },
]

function ThemeCard() {
  const colors = useThemeColors()
  const { settings, setSetting } = useSettings()

  return (
    <SettingsCard>
      <View className="flex-row items-center justify-between px-4 pt-4">
        <Text className="font-medium text-foreground">Theme</Text>
        <Text variant="small" className="font-normal text-muted-foreground">
          {THEME_OPTIONS.find((option) => option.key === settings.theme)?.label ?? "System"}
        </Text>
      </View>
      <View className="m-4 mt-3 flex-row gap-1 rounded-xl bg-secondary p-1">
        {THEME_OPTIONS.map(({ key, label, icon: Icon }) => {
          const active = settings.theme === key
          return (
            <Pressable
              key={key}
              onPress={() => setSetting("theme", key)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${label} theme`}
              className={`flex-1 flex-row items-center justify-center gap-1.5 rounded-lg py-2 ${
                active ? "bg-card" : "bg-transparent"
              }`}
            >
              <Icon
                size={15}
                color={active ? colors.primary : colors.mutedForeground}
                strokeWidth={2}
              />
              <Text variant="small" className={active ? "text-primary" : "text-muted-foreground"}>
                {label}
              </Text>
            </Pressable>
          )
        })}
      </View>
    </SettingsCard>
  )
}

export default function SettingsScreen() {
  const colors = useThemeColors()
  const router = useRouter()
  const { settings, setSetting } = useSettings()
  const { user } = useUser()

  return (
    <SafeArea edges={["top", "left", "right"]}>
      <ScrollView
        contentContainerClassName="gap-5 px-4 pb-10 pt-3"
        showsVerticalScrollIndicator={false}
      >
        <Text variant="h2" className="px-1 text-foreground">
          Settings
        </Text>

        {user ? (
          <Pressable
            onPress={() => router.navigate("/profile")}
            accessibilityRole="button"
            className="flex-row items-center gap-3 rounded-2xl border border-border bg-card p-4"
          >
            <UserAvatar size={44} avatar={user.avatar ?? null} name={user.fullName} />
            <View className="flex-1 gap-0.5">
              <Text className="font-semibold text-foreground">{user.fullName}</Text>
              <Text variant="small" className="font-normal text-muted-foreground">
                @{user.username}
              </Text>
            </View>
            <ChevronRight size={18} color={colors.mutedForeground} />
          </Pressable>
        ) : null}

        <View className="gap-2">
          <SettingsSectionLabel>Notifications</SettingsSectionLabel>
          <SettingsCard>
            <SettingsSwitchRow
              title="Message notifications"
              description="Alerts for new messages"
              value={settings.messageNotifications}
              onChange={(next) => setSetting("messageNotifications", next)}
            />
            <Separator />
            <SettingsSwitchRow
              title="Sound"
              description="Play a sound for new messages"
              value={settings.notificationSound}
              onChange={(next) => setSetting("notificationSound", next)}
              disabled={!settings.messageNotifications}
            />
          </SettingsCard>
        </View>

        <View className="gap-2">
          <SettingsSectionLabel>Appearance</SettingsSectionLabel>
          <ThemeCard />
        </View>

        <View className="gap-2">
          <SettingsSectionLabel>Privacy</SettingsSectionLabel>
          <SettingsCard>
            <SettingsLinkRow
              title="Blocked contacts"
              description="Manage people you have blocked"
              icon={Lock}
              value="Soon"
              chevron={false}
            />
          </SettingsCard>
        </View>

        <View className="gap-2">
          <SettingsSectionLabel>General</SettingsSectionLabel>
          <SettingsCard>
            <SettingsLinkRow title="Report a problem" icon={Bug} value="Soon" chevron={false} />
            <Separator />
            <SettingsLinkRow
              title="About Chatslock"
              icon={Info}
              value={`v${APP_VERSION}`}
              chevron={false}
            />
          </SettingsCard>
        </View>

        <View className="gap-2">
          <SettingsSectionLabel>Danger Zone</SettingsSectionLabel>
          <SettingsCard destructive>
            <SettingsLinkRow
              title="Delete account"
              icon={Trash2}
              destructive
              onPress={() => void Linking.openURL(deleteAccountUrl())}
            />
          </SettingsCard>
        </View>

        <Text variant="small" className="text-center font-normal text-muted-foreground">
          Chatslock v{APP_VERSION}
        </Text>
      </ScrollView>
    </SafeArea>
  )
}
