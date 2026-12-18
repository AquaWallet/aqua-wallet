import * as fs from 'fs';
import * as path from 'path';
import { AquaPrimitiveColors, DarkColors, LightColors } from '../../../src/theme/colors';

const ASSETS = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  'ios',
  'AquaPriceWidget',
  'Assets.xcassets',
);

// The widget can't read the RN theme, so its asset catalog copies these values.
const EXPECTED: Record<string, { light: string; dark: string }> = {
  SurfacePrimary: { light: LightColors.surfacePrimary, dark: DarkColors.surfacePrimary },
  SurfaceSecondary: { light: LightColors.surfaceSecondary, dark: DarkColors.surfaceSecondary },
  TextPrimary: { light: LightColors.textPrimary, dark: DarkColors.textPrimary },
  TextSecondary: { light: LightColors.textSecondary, dark: DarkColors.textSecondary },
  AccentSuccess: { light: LightColors.accentSuccess, dark: DarkColors.accentSuccess },
  AccentDanger: { light: LightColors.accentDanger, dark: DarkColors.accentDanger },
  Chart: { light: AquaPrimitiveColors.aquaBlue300, dark: AquaPrimitiveColors.aquaBlue300 },
};

interface ColorSet {
  colors: Array<{
    appearances?: Array<{ appearance: string; value: string }>;
    color: { components: { red: string; green: string; blue: string; alpha: string } };
  }>;
}

function readColorSet(name: string): { light: string; dark: string } {
  const json = fs.readFileSync(path.join(ASSETS, `${name}.colorset`, 'Contents.json'), 'utf8');
  const { colors } = JSON.parse(json) as ColorSet;
  const toHex = ({ components }: ColorSet['colors'][number]['color']): string => {
    expect(Number(components.alpha)).toBe(1);
    const channels = [components.red, components.green, components.blue];
    return `#${channels.map(c => Number(c).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  };
  const isDark = (entry: ColorSet['colors'][number]): boolean =>
    entry.appearances?.some(a => a.appearance === 'luminosity' && a.value === 'dark') ?? false;
  const light = colors.filter(entry => !entry.appearances);
  const dark = colors.filter(isDark);
  expect([light.length, dark.length]).toStrictEqual([1, 1]);
  return { light: toHex(light[0].color), dark: toHex(dark[0].color) };
}

it('maps every colour in the widget asset catalog to a theme token', () => {
  const colorSets = fs
    .readdirSync(ASSETS)
    .filter(entry => entry.endsWith('.colorset'))
    .map(entry => entry.replace(/\.colorset$/, ''))
    .sort();
  expect(colorSets).toStrictEqual(Object.keys(EXPECTED).sort());
});

it.each(Object.entries(EXPECTED))('%s matches the theme in light and dark', (name, expected) => {
  expect(readColorSet(name)).toStrictEqual({
    light: expected.light.toUpperCase(),
    dark: expected.dark.toUpperCase(),
  });
});
