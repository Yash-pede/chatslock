import { useState } from "react"
import { Share, View } from "react-native"
import { QrCode, Share2 } from "lucide-react-native"
import {
  QrCodeModal,
  Separator,
  SettingsCard,
  SettingsLinkRow,
  SettingsSectionLabel,
  Text,
} from "@repo/ui"

/** QR code + share for a member's public profile link. */
export function PublicLinkGroup({ link, name }: { link: string; name: string }) {
  const [qrOpen, setQrOpen] = useState(false)

  const share = () =>
    void Share.share({
      title: `${name} on Chatslock`,
      message: `Chat with ${name} on Chatslock: ${link}`,
      url: link,
    })

  return (
    <View className="gap-2">
      <SettingsSectionLabel>Public profile</SettingsSectionLabel>
      <SettingsCard>
        <SettingsLinkRow
          title="Show QR code"
          description="Scan to start a conversation"
          icon={QrCode}
          onPress={() => setQrOpen(true)}
        />
        <Separator />
        <SettingsLinkRow
          title="Share link"
          description="Send your profile to someone"
          icon={Share2}
          onPress={share}
        />
      </SettingsCard>
      <Text variant="small" className="mx-1 font-normal leading-5 text-muted-foreground">
        Your link lets people start a conversation with you without seeing your phone number.
      </Text>

      <QrCodeModal visible={qrOpen} value={link} label={name} onClose={() => setQrOpen(false)} />
    </View>
  )
}
