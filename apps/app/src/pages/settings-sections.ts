import type { IconName } from './page-shell.ts'

/** The settings sections listed in the account menu: personal first, then the workspace. */
export const SETTINGS_SECTIONS = ['profile', 'agents', 'members', 'workspace'] as const

/** All settings sections, including instance-wide deployment settings shown only to instance admins. */
export const ALL_SETTINGS_SECTIONS = [...SETTINGS_SECTIONS, 'deployment'] as const
export type SettingsSection = (typeof ALL_SETTINGS_SECTIONS)[number]

export const SETTINGS_SECTION_ICONS: Record<SettingsSection, IconName> = {
  profile: 'UserRound',
  agents: 'Bot',
  members: 'Users',
  workspace: 'Settings',
  deployment: 'ShieldCheck',
}

/** The colour schemes a person can pick; the vendored kit stores the choice per browser and follows the OS for 'system'. */
export const THEME_CHOICES = ['system', 'light', 'dark'] as const
export type ThemeChoice = (typeof THEME_CHOICES)[number]
