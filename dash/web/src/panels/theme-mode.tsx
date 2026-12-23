// Light or dark, or as the system: the same choice in Settings and at the first launch.
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { isThemeChoice, useTheme } from '@/theme/theme'

export function ThemeMode(props: { 'aria-label'?: string; 'aria-labelledby'?: string }) {
  const [theme, setTheme] = useTheme()
  return (
    <ToggleGroup value={[theme]} onValueChange={(value) => isThemeChoice(value[0]) && setTheme(value[0])} {...props}>
      <ToggleGroupItem value="system">System</ToggleGroupItem>
      <ToggleGroupItem value="light">Light</ToggleGroupItem>
      <ToggleGroupItem value="dark">Dark</ToggleGroupItem>
    </ToggleGroup>
  )
}
