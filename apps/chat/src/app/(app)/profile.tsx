import { useState } from "react"
import { ScrollView, View } from "react-native"
import { useRouter } from "expo-router"
import { AtSign, KeyRound, LogOut, Phone, ShieldCheck, Timer, UserRound } from "lucide-react-native"
import {
  SafeArea,
  Separator,
  SettingsCard,
  SettingsLinkRow,
  SettingsSectionLabel,
  Text,
} from "@repo/ui"
import { extractErrorMessage, usersApi } from "@repo/utils"
import { userProfileUrl } from "@/lib/links"
import { useAuth } from "@/context/AuthContext"
import { useProfile } from "@/context/profile/ProfileContext"
import { AvatarViewer } from "@/components/profile/avatar-viewer"
import { NameEditor } from "@/components/profile/name-editor"
import { ProfileHeader } from "@/components/profile/profile-header"
import { PublicLinkGroup } from "@/components/profile/public-link-group"
import { useAvatarUpload } from "@/components/profile/use-avatar-upload"
import { ErrorBanner } from "@/components/error-banner"
import { SignOutDialog } from "@/components/sign-out-dialog"

export default function ProfileScreen() {
  const router = useRouter()
  const { user, reload } = useProfile()
  const { signOut } = useAuth()

  const [avatarUri, setAvatarUri] = useState<string | null>(null)
  const [viewerOpen, setViewerOpen] = useState(false)
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState("")
  const [nameError, setNameError] = useState<string | null>(null)
  const [signOutOpen, setSignOutOpen] = useState(false)

  const avatarUpload = useAvatarUpload(async (url) => {
    setAvatarUri(url)
    await reload()
  })

  const name = user?.fullName ?? user?.username ?? "Your profile"
  const avatar = avatarUri ?? user?.avatar ?? null
  const handle = user?.username ? `@${user.username}` : "Chatslock member"
  const publicLink = user?.username ? userProfileUrl(user.username) : null
  const trimmedDraft = nameDraft.trim()
  const canSaveName = trimmedDraft.length >= 3 && trimmedDraft !== (user?.fullName ?? "")

  const startEditingName = () => {
    setNameDraft(user?.fullName ?? "")
    setNameError(null)
    setEditingName(true)
  }

  const saveName = async () => {
    if (trimmedDraft.length < 3) {
      const message = "Name must be at least 3 characters."
      setNameError(message)
      throw new Error(message)
    }
    try {
      await usersApi.updateMe({ fullName: trimmedDraft })
      await reload()
      setEditingName(false)
    } catch (e) {
      setNameError(extractErrorMessage(e))
      throw e
    }
  }

  return (
    <SafeArea edges={["top", "left", "right"]}>
      <ScrollView
        contentContainerClassName="gap-5 px-4 pb-10 pt-3"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text variant="h2" className="px-1 text-foreground">
          My Profile
        </Text>

        <ProfileHeader
          avatar={avatar}
          name={name}
          handle={handle}
          roleLabel={user?.role === "agent" ? "Support agent" : "Member"}
          uploading={avatarUpload.uploading}
          onPressAvatar={() => {
            if (avatar) setViewerOpen(true)
            else void avatarUpload.pick()
          }}
        />

        {avatarUpload.error ? (
          <ErrorBanner message={avatarUpload.error} onDismiss={avatarUpload.clearError} />
        ) : null}

        <View className="gap-2">
          <SettingsSectionLabel>Account</SettingsSectionLabel>
          <SettingsCard>
            {editingName ? (
              <NameEditor
                draft={nameDraft}
                onChange={(next) => {
                  setNameDraft(next)
                  setNameError(null)
                }}
                onSave={saveName}
                onCancel={() => setEditingName(false)}
                canSave={canSaveName}
              />
            ) : (
              <SettingsLinkRow
                title="Name"
                description={user?.fullName ?? "Add your name"}
                icon={UserRound}
                onPress={startEditingName}
              />
            )}
            <Separator />
            <SettingsLinkRow
              title="Username"
              description={handle}
              icon={AtSign}
              value="Locked"
              chevron={false}
            />
            {user?.phone ? (
              <>
                <Separator />
                <SettingsLinkRow
                  title="Phone"
                  description={user.phone}
                  icon={Phone}
                  value="Private"
                  chevron={false}
                />
              </>
            ) : null}
          </SettingsCard>
        </View>

        {nameError ? (
          <Text variant="small" className="px-1 text-destructive">
            {nameError}
          </Text>
        ) : null}

        {publicLink ? <PublicLinkGroup link={publicLink} name={name} /> : null}

        <View className="gap-2">
          <SettingsSectionLabel>Privacy</SettingsSectionLabel>
          <SettingsCard>
            <SettingsLinkRow
              title="Messages auto-delete"
              description="Chats are permanently deleted after 30 days."
              icon={Timer}
              value="30 days"
              chevron={false}
            />
            <Separator />
            <SettingsLinkRow
              title="Active sessions"
              description="Devices signed in to your account"
              icon={KeyRound}
              onPress={() => router.push("/sessions")}
            />
            <Separator />
            <SettingsLinkRow
              title="End-to-end encrypted"
              description="Messages stay between you and your friend."
              icon={ShieldCheck}
              value="On"
              chevron={false}
            />
          </SettingsCard>
        </View>

        <SettingsCard destructive>
          <SettingsLinkRow
            title="Sign out"
            icon={LogOut}
            destructive
            onPress={() => setSignOutOpen(true)}
          />
        </SettingsCard>

        <Text variant="small" className="text-center font-normal text-muted-foreground">
          Chatslock — your phone number is never shown to other members.
        </Text>
      </ScrollView>

      <SignOutDialog
        open={signOutOpen}
        onOpenChange={setSignOutOpen}
        onConfirm={() => void signOut()}
      />

      <AvatarViewer
        visible={viewerOpen}
        uri={avatar}
        name={name}
        onClose={() => setViewerOpen(false)}
        onEdit={() => {
          setViewerOpen(false)
          void avatarUpload.pick()
        }}
      />
    </SafeArea>
  )
}
