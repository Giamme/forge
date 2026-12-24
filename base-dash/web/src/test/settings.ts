import { settingId, type SettingName } from '@/lib/settings'

// notOnPage are the names of the settings that the page does not have. One that is offered by name must be there: an
// address leads to it.
export function notOnPage(settings: readonly SettingName[]): string[] {
  return settings.map(({ name }) => name).filter((name) => !document.querySelector(`[data-setting-name="${settingId(name)}"]`))
}
