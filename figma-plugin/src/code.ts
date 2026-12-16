const PLUGIN_KEY = 'flowboard-generator';
const GENERATED_ROOT = 'flowboard-generated-root';
const FONT = { family: 'Noto Sans TC', style: 'Regular' } as FontName;
const FONT_MEDIUM = { family: 'Noto Sans TC', style: 'Medium' } as FontName;
const FONT_BOLD = { family: 'Noto Sans TC', style: 'Bold' } as FontName;
let resolvedFonts = { regular: FONT, medium: FONT_MEDIUM, bold: FONT_BOLD };

type GeneratorAction = 'all' | 'foundations' | 'components' | 'screens' | 'email-verification' | 'password-recovery' | 'avatar-settings' | 'board-phase-a' | 'board-phase-a-plus' | 'board-add-column' | 'board-management';
type Direction = 'HORIZONTAL' | 'VERTICAL';
type ColorMap = Record<string, string>;
type NotificationViewport = 'Desktop' | 'Mobile';
type NotificationState = 'Default' | 'Loading' | 'Empty' | 'Error';
type NotificationReadScope = 'Single' | 'All';
type NotificationReadState = 'Default' | 'Processing' | 'Complete' | 'Error';
type InvitationDetailState = 'Loading' | 'Pending' | 'Responding' | 'Accepted' | 'Declined' | 'Unavailable';
type WorkspaceProjectLayout = 'DesktopRecent' | 'DesktopGrid' | 'TabletRecent' | 'TabletGrid' | 'MobileRecent' | 'MobileGrid';
type WorkspaceProjectPreview = 'Columns' | 'Timeline' | 'Progress';

interface TokenStore {
  colors: Record<string, Variable>;
  spacing: Record<string, Variable>;
  radii: Record<string, Variable>;
  textStyles: Record<string, TextStyle>;
  shadow?: EffectStyle;
  variablesAvailable: boolean;
}

const tokenStore: TokenStore = {
  colors: {},
  spacing: {},
  radii: {},
  textStyles: {},
  variablesAvailable: false,
};
const componentSets: Record<string, ComponentSetNode | undefined> = {};
const standaloneComponents: Record<string, ComponentNode | undefined> = {};

const colors: ColorMap = {
  'bg/canvas': '#E9ECF1',
  'bg/auth': '#F7F8FA',
  'bg/surface': '#FFFFFF',
  'bg/subtle': '#F7F8FA',
  'bg/dark': '#29324A',
  'bg/dark-raised': '#44506A',
  'bg/auth-card': '#36415D',
  'text/primary': '#29324A',
  'text/secondary': '#697287',
  'text/tertiary': '#8B95A8',
  'text/on-dark': '#F7F8FA',
  'text/on-dark-muted': '#BFC7D7',
  'text/on-coral': '#172033',
  'border/default': '#D7DCE5',
  'border/strong': '#CDD3DE',
  'action/primary': '#DF6E51',
  'action/primary-hover': '#C4573E',
  'action/primary-soft': '#FCE5DF',
  'feedback/danger': '#B33B2E',
  'feedback/danger-soft': '#FCE8E5',
  'flow/ready': '#DF6E51',
  'flow/active': '#A9D2C8',
  'flow/active-strong': '#6EA99E',
  'flow/active-soft': '#E3F1EC',
  'flow/review': '#E6B960',
  'flow/review-soft': '#FFF1D8',
  'flow/done': '#907ECE',
  'flow/done-soft': '#E9E6F7',
  'category/coral': '#9F3F2C',
  'category/coral-soft': '#FCE5DF',
  'category/mint': '#31665D',
  'category/mint-soft': '#E3F1EC',
  'category/amber': '#7A4D00',
  'category/amber-soft': '#FFF1D8',
  'category/lavender': '#55438F',
  'category/lavender-soft': '#E9E6F7',
  'category/teal': '#1F6868',
  'category/teal-soft': '#DEF3F1',
  'category/blue': '#315B8F',
  'category/blue-soft': '#E4EEFB',
  'category/rose': '#92324E', 'category/rose-soft': '#FDE7EE',
  'category/orange': '#934510', 'category/orange-soft': '#FFEAD6',
  'category/lime': '#496D17', 'category/lime-soft': '#EDF7DB',
  'category/cyan': '#216A85', 'category/cyan-soft': '#E0F3F9',
  'category/indigo': '#45488E', 'category/indigo-soft': '#E9EAFF',
  'category/violet': '#633C95', 'category/violet-soft': '#F1E6FA',
  'category/pink': '#923565', 'category/pink-soft': '#FBE6F1',
  'category/slate': '#465066', 'category/slate-soft': '#E8EBF0',
};

const categoryColorKeys = ['coral', 'rose', 'orange', 'mint', 'amber', 'lime', 'teal', 'cyan', 'lavender', 'indigo', 'violet', 'pink', 'blue', 'slate'] as const;

const spacing = { 'space/1': 4, 'space/2': 8, 'space/3': 12, 'space/4': 16, 'space/5': 20, 'space/6': 24, 'space/8': 32, 'space/10': 40, 'space/12': 48, 'space/16': 64 };
const radii = { 'radius/sm': 8, 'radius/md': 9, 'radius/lg': 12, 'radius/xl': 18, 'radius/full': 999 };
const typeScale = {
  'Heading / H1': { size: 32, lineHeight: 42, weight: 'bold' },
  'Heading / H2': { size: 24, lineHeight: 34, weight: 'bold' },
  'Heading / H3': { size: 18, lineHeight: 28, weight: 'bold' },
  'Heading / Auth Display': { size: 42, lineHeight: 58, weight: 'bold' },
  'Heading / Auth Hero': { size: 37, lineHeight: 56, weight: 'bold' },
  'Heading / Auth Card': { size: 20, lineHeight: 28, weight: 'bold' },
  'Heading / Auth Email': { size: 24, lineHeight: 34, weight: 'medium' },
  'Body / Large': { size: 16, lineHeight: 26, weight: 'regular' },
  'Body / Medium': { size: 14, lineHeight: 22, weight: 'regular' },
  'Body / Small': { size: 12, lineHeight: 18, weight: 'regular' },
  'Label / Medium': { size: 14, lineHeight: 20, weight: 'bold' },
  'Label / Small': { size: 11, lineHeight: 16, weight: 'medium' },
} as const;

function hex(hex: string): RGB {
  const normalized = hex.replace('#', '');
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16) / 255,
    g: Number.parseInt(normalized.slice(2, 4), 16) / 255,
    b: Number.parseInt(normalized.slice(4, 6), 16) / 255,
  };
}

function solid(value: string): SolidPaint {
  return { type: 'SOLID', color: hex(value) };
}

function postStatus(text: string): void {
  figma.ui.postMessage({ type: 'status', text });
}

function tag(node: BaseNode, kind: string): void {
  node.setPluginData(PLUGIN_KEY, kind);
}

function applyFill(node: GeometryMixin, colorName: string): void {
  const color = colors[colorName] ?? colors['bg/surface'];
  const variable = tokenStore.colors[colorName];
  try {
    if (variable) {
      const paint = (figma.variables as any).setBoundVariableForPaint(solid(color), 'color', variable);
      node.fills = [paint];
      return;
    }
  } catch {
    // Variables are a progressive enhancement; a native paint is still editable.
  }
  node.fills = [solid(color)];
}

function applyStroke(node: GeometryMixin, colorName = 'border/default', weight = 1): void {
  node.strokes = [solid(colors[colorName])];
  node.strokeWeight = weight;
}

function setRadius(node: RectangleNode | FrameNode | ComponentNode | InstanceNode, tokenName: string): void {
  const value = radii[tokenName as keyof typeof radii] ?? 0;
  node.cornerRadius = value;
  try {
    const variable = tokenStore.radii[tokenName];
    if (variable) (node as any).setBoundVariable('cornerRadius', variable);
  } catch {
    // Keep the literal radius when Variables are unavailable.
  }
}

function setPadding(node: FrameNode | ComponentNode, top: number, right = top, bottom = top, left = right): void {
  node.paddingTop = top;
  node.paddingRight = right;
  node.paddingBottom = bottom;
  node.paddingLeft = left;
}

function auto(name: string, direction: Direction, options: { gap?: number; padding?: [number, number?, number?, number?]; fill?: string; stroke?: string; radius?: string } = {}): FrameNode {
  const node = figma.createFrame();
  node.name = name;
  node.layoutMode = direction;
  node.primaryAxisSizingMode = 'AUTO';
  node.counterAxisSizingMode = 'AUTO';
  node.itemSpacing = options.gap ?? 0;
  if (options.padding) setPadding(node, options.padding[0], options.padding[1], options.padding[2], options.padding[3]);
  if (options.fill) applyFill(node, options.fill);
  else node.fills = [];
  if (options.stroke) applyStroke(node, options.stroke);
  if (options.radius) setRadius(node, options.radius);
  return node;
}

function fixed(node: FrameNode | ComponentNode | InstanceNode, width: number, height: number): void {
  node.resize(width, height);
  if ('primaryAxisSizingMode' in node) {
    node.primaryAxisSizingMode = 'FIXED';
    node.counterAxisSizingMode = 'FIXED';
  }
}

function stretch(node: SceneNode): void {
  try {
    (node as any).layoutAlign = 'STRETCH';
  } catch {
    // Some nodes are deliberately fixed (for example avatars).
  }
}

function loadableFont(weight: 'regular' | 'medium' | 'bold'): FontName {
  return resolvedFonts[weight];
}

function text(name: string, content: string, style: keyof typeof typeScale = 'Body / Medium', colorName = 'text/primary'): TextNode {
  const node = figma.createText();
  node.name = name;
  const definition = typeScale[style];
  node.fontName = loadableFont(definition.weight);
  node.characters = content;
  node.fontSize = definition.size;
  node.lineHeight = { unit: 'PIXELS', value: definition.lineHeight };
  applyFill(node, colorName);
  return node;
}

function icon(name: string, svgBody: string, size: number, colorName = 'text/secondary', viewBox = '0 0 24 24'): FrameNode {
  const svg = `<svg width="${size}" height="${size}" viewBox="${viewBox}" fill="none" xmlns="http://www.w3.org/2000/svg">${svgBody.replaceAll('currentColor', colors[colorName])}</svg>`;
  const node = figma.createNodeFromSvg(svg);
  node.name = name;
  node.resize(size, size);
  return node;
}

function dragHandle(size = 44): FrameNode {
  const target = auto('Card drag handle', 'HORIZONTAL', { padding: [(size - 12) / 2], fill: 'bg/surface', radius: 'radius/md' });
  fixed(target, size, size);
  target.appendChild(icon('Grip icon', '<circle cx="8" cy="5" r="1.5" fill="currentColor"/><circle cx="16" cy="5" r="1.5" fill="currentColor"/><circle cx="8" cy="12" r="1.5" fill="currentColor"/><circle cx="16" cy="12" r="1.5" fill="currentColor"/><circle cx="8" cy="19" r="1.5" fill="currentColor"/><circle cx="16" cy="19" r="1.5" fill="currentColor"/>', 12));
  return target;
}

function getOrCreatePage(name: string): PageNode {
  const existing = figma.root.children.find((page) => page.name === name);
  return existing ?? figma.createPage();
}

async function preparePage(name: string, rootName: string): Promise<FrameNode> {
  const page = getOrCreatePage(name);
  page.name = name;
  await figma.setCurrentPageAsync(page);
  const oldRoot = page.children.find((child) => child.getPluginData(PLUGIN_KEY) === GENERATED_ROOT && child.name === rootName);
  oldRoot?.remove();
  const root = auto(rootName, 'HORIZONTAL', { gap: 80 });
  tag(root, GENERATED_ROOT);
  root.x = 80;
  root.y = 80;
  return root;
}

async function existingGeneratedRoot(pageName: string, rootName: string): Promise<FrameNode | undefined> {
  const page = figma.root.children.find((candidate) => candidate.name === pageName);
  if (!page) return undefined;
  await figma.setCurrentPageAsync(page);
  return page?.children.find((child) => child.name === rootName && child.getPluginData(PLUGIN_KEY) === GENERATED_ROOT) as FrameNode | undefined;
}

async function findCollection(name: string): Promise<VariableCollection | undefined> {
  return (await figma.variables.getLocalVariableCollectionsAsync()).find((collection) => collection.name === name);
}

async function getOrCreateCollection(name: string): Promise<VariableCollection> {
  return (await findCollection(name)) ?? figma.variables.createVariableCollection(name);
}

async function getOrCreateVariable(collection: VariableCollection, name: string, type: VariableResolvedDataType, value: VariableValue, scopes: VariableScope[]): Promise<Variable> {
  const current = (await figma.variables.getLocalVariablesAsync(type)).find((variable) => variable.variableCollectionId === collection.id && variable.name === name);
  const variable = current ?? figma.variables.createVariable(name, collection, type);
  variable.scopes = scopes;
  variable.setValueForMode(collection.modes[0].modeId, value);
  return variable;
}

async function getOrCreateTextStyle(name: string, size: number, lineHeight: number, weight: 'regular' | 'medium' | 'bold'): Promise<TextStyle> {
  const style = (await figma.getLocalTextStylesAsync()).find((current) => current.name === name) ?? figma.createTextStyle();
  style.name = name;
  style.fontName = loadableFont(weight);
  style.fontSize = size;
  style.lineHeight = { unit: 'PIXELS', value: lineHeight };
  style.description = `Flowboard ${name}; Noto Sans TC ${size}px / ${lineHeight}px`;
  tokenStore.textStyles[name] = style;
  return style;
}

async function ensureFonts(): Promise<void> {
  try {
    const fonts = await figma.listAvailableFontsAsync();
    const pick = (style: string, fallback: FontName): FontName => {
      const exact = fonts.find((font) => font.fontName.family === 'Noto Sans TC' && font.fontName.style === style);
      const sameFamily = fonts.find((font) => font.fontName.family === 'Noto Sans TC');
      return exact?.fontName ?? sameFamily?.fontName ?? fallback;
    };
    resolvedFonts = {
      regular: pick('Regular', FONT),
      medium: pick('Medium', FONT_MEDIUM),
      bold: pick('Bold', FONT_BOLD),
    };
    await Promise.all(Object.values(resolvedFonts).map((font) => figma.loadFontAsync(font)));
  } catch (error) {
    // A font outage must not lose the whole native-layout generation. The UI makes
    // this explicit so the user can replace the temporary default in Figma later.
    const fallback = { family: 'Inter', style: 'Regular' } as FontName;
    await figma.loadFontAsync(fallback);
    resolvedFonts = { regular: fallback, medium: fallback, bold: fallback };
    figma.notify(`Noto Sans TC could not be loaded; Figma default is temporary. ${String(error)}`, { error: true, timeout: 6000 });
  }
}

async function buildFoundations(): Promise<FrameNode> {
  const root = await preparePage('01 · Foundations', 'Flowboard Foundations');
  root.layoutMode = 'VERTICAL';
  root.itemSpacing = 48;
  root.paddingTop = root.paddingRight = root.paddingBottom = root.paddingLeft = 40;
  applyFill(root, 'bg/auth');

  try {
    const primitives = await getOrCreateCollection('Flowboard / Primitives');
    const semantic = await getOrCreateCollection('Flowboard / Color');
    const layout = await getOrCreateCollection('Flowboard / Layout');
    for (const [name, value] of Object.entries(colors)) {
      const primitive = await getOrCreateVariable(primitives, `color/${name}`, 'COLOR', hex(value), []);
      const scopes: VariableScope[] = name.startsWith('text/') ? ['TEXT_FILL'] : name.startsWith('border/') ? ['STROKE_COLOR'] : ['FRAME_FILL', 'SHAPE_FILL'];
      const semanticVariable = await getOrCreateVariable(semantic, name, 'COLOR', { type: 'VARIABLE_ALIAS', id: primitive.id }, scopes);
      tokenStore.colors[name] = semanticVariable;
    }
    for (const [name, value] of Object.entries(spacing)) tokenStore.spacing[name] = await getOrCreateVariable(layout, name, 'FLOAT', value, ['GAP', 'WIDTH_HEIGHT']);
    for (const [name, value] of Object.entries(radii)) tokenStore.radii[name] = await getOrCreateVariable(layout, name, 'FLOAT', value, ['CORNER_RADIUS']);
    tokenStore.variablesAvailable = true;
  } catch (error) {
    tokenStore.variablesAvailable = false;
    figma.notify(`Variables unavailable; continued with native styles. ${String(error)}`, { error: true, timeout: 5000 });
  }

  await getOrCreateTextStyle('Heading / H1', 32, 42, 'bold');
  await getOrCreateTextStyle('Heading / H2', 24, 34, 'bold');
  await getOrCreateTextStyle('Heading / H3', 18, 28, 'bold');
  await getOrCreateTextStyle('Heading / Auth Display', 42, 58, 'bold');
  await getOrCreateTextStyle('Heading / Auth Hero', 37, 56, 'bold');
  await getOrCreateTextStyle('Heading / Auth Card', 20, 28, 'bold');
  await getOrCreateTextStyle('Heading / Auth Email', 24, 34, 'medium');
  await getOrCreateTextStyle('Body / Large', 16, 26, 'regular');
  await getOrCreateTextStyle('Body / Medium', 14, 22, 'regular');
  await getOrCreateTextStyle('Body / Small', 12, 18, 'regular');
  await getOrCreateTextStyle('Label / Medium', 14, 20, 'bold');
  await getOrCreateTextStyle('Label / Small', 11, 16, 'medium');

  const shadow = (await figma.getLocalEffectStylesAsync()).find((style) => style.name === 'Shadow / Card') ?? figma.createEffectStyle();
  shadow.name = 'Shadow / Card';
  shadow.description = '0 4px 14px rgb(41 50 74 / 10%)';
  shadow.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#29324A'), a: 0.1 }, offset: { x: 0, y: 4 }, radius: 14, spread: 0, visible: true, blendMode: 'NORMAL' }];
  tokenStore.shadow = shadow;

  root.appendChild(text('Title', 'Flowboard Foundations', 'Heading / H1'));
  root.appendChild(text('Description', '由 Vue / Tailwind tokens 與既有 SVG 視覺系統重建。所有元件優先綁定 Variables；若 Variables API 不可用則保留可編輯的原生 Styles。', 'Body / Large', 'text/secondary'));

  const swatches = auto('Color / Semantic', 'HORIZONTAL', { gap: 12 });
  Object.entries(colors).forEach(([name, value]) => {
    const swatch = auto(`Color / ${name}`, 'VERTICAL', { gap: 8, padding: [12], fill: 'bg/surface', radius: 'radius/lg' });
    fixed(swatch, 152, 116);
    const chip = figma.createRectangle();
    chip.name = 'Color sample';
    chip.resize(128, 44);
    chip.cornerRadius = 8;
    chip.fills = [solid(value)];
    swatch.appendChild(chip);
    swatch.appendChild(text('Token name', name, 'Label / Small'));
    swatches.appendChild(swatch);
  });
  root.appendChild(swatches);

  const typography = auto('Typography', 'VERTICAL', { gap: 16, padding: [24], fill: 'bg/surface', radius: 'radius/lg' });
  (Object.keys(typeScale) as Array<keyof typeof typeScale>).forEach((styleName) => typography.appendChild(text(styleName, styleName.replace(' / ', ' — Flowboard typography'), styleName)));
  root.appendChild(typography);

  const scale = auto('Layout tokens', 'HORIZONTAL', { gap: 12 });
  [...Object.entries(spacing), ...Object.entries(radii)].forEach(([name, value]) => {
    const token = auto(name, 'VERTICAL', { gap: 8, padding: [12], fill: 'bg/surface', radius: 'radius/md' });
    fixed(token, 128, 80);
    token.appendChild(text('Name', name, 'Label / Small'));
    token.appendChild(text('Value', `${value}px`, 'Heading / H3'));
    scale.appendChild(token);
  });
  root.appendChild(scale);
  return root;
}

function buttonVariant(style: string): ComponentNode {
  const button = figma.createComponent();
  button.name = `Style=${style}, Size=Default`;
  button.description = 'shadcn-vue/Button · Horizontal Auto Layout · Hug contents · Padding 12px 20px';
  button.layoutMode = 'HORIZONTAL';
  button.primaryAxisSizingMode = 'AUTO';
  button.counterAxisSizingMode = 'AUTO';
  button.primaryAxisAlignItems = 'CENTER';
  button.counterAxisAlignItems = 'CENTER';
  button.itemSpacing = 8;
  setPadding(button, 12, 20);
  setRadius(button, 'radius/md');
  const dark = style === 'Primary' || style === 'Danger';
  applyFill(button, dark ? 'action/primary' : style === 'Ghost' ? 'bg/subtle' : 'bg/surface');
  if (!dark) applyStroke(button);
  const label = text('Label', style === 'Primary' ? '建立' : style === 'Danger' ? '刪除卡片' : style === 'Outline' ? '取消' : '更多操作', 'Label / Medium', dark ? 'text/on-dark' : 'text/primary');
  button.appendChild(label);
  return button;
}

function inputVariant(state: string): ComponentNode {
  const input = figma.createComponent();
  input.name = `State=${state}`;
  input.description = 'common/Input + common/FormField · Vertical Auto Layout · Label + control + helper text';
  input.layoutMode = 'VERTICAL';
  input.primaryAxisSizingMode = 'AUTO';
  input.counterAxisSizingMode = 'FIXED';
  input.itemSpacing = 8;
  input.resize(320, 100);
  input.fills = [];
  input.appendChild(text('Label', '電子郵件', 'Label / Medium'));
  const control = auto('Input control', 'HORIZONTAL', { padding: [14, 16], fill: 'bg/surface', radius: 'radius/md' });
  fixed(control, 320, 52);
  stretch(control);
  applyStroke(control, state === 'Focused' ? 'action/primary' : 'border/default', state === 'Focused' ? 2 : 1);
  control.appendChild(text('Value', state === 'Filled' ? 'you@example.com' : '輸入內容', 'Body / Medium', state === 'Filled' ? 'text/primary' : 'text/tertiary'));
  input.appendChild(control);
  input.appendChild(text('Helper', state === 'Error' ? '請輸入有效的電子郵件地址' : '請使用工作用電子郵件', 'Body / Small', state === 'Error' ? 'action/primary' : 'text/secondary'));
  return input;
}

function avatarVariant(size: number): ComponentNode {
  const avatar = figma.createComponent();
  avatar.name = `Size=${size}`;
  avatar.description = 'Avatar · fixed square · circular';
  avatar.resize(size, size);
  applyFill(avatar, 'flow/active');
  avatar.cornerRadius = size / 2;
  const initial = text('Initial', 'J', size >= 32 ? 'Label / Medium' : 'Label / Small');
  initial.textAlignHorizontal = 'CENTER';
  initial.textAutoResize = 'WIDTH_AND_HEIGHT';
  initial.resize(size, size);
  initial.textAlignVertical = 'CENTER';
  avatar.appendChild(initial);
  return avatar;
}

function badgeVariant(style: string, color: string): ComponentNode {
  const badge = figma.createComponent();
  badge.name = `Style=${style}`;
  badge.description = 'Horizontal Auto Layout · Hug contents · 20px high';
  badge.layoutMode = 'HORIZONTAL';
  badge.primaryAxisSizingMode = 'AUTO';
  badge.counterAxisSizingMode = 'AUTO';
  badge.primaryAxisAlignItems = 'CENTER';
  badge.counterAxisAlignItems = 'CENTER';
  setPadding(badge, 3, 10);
  badge.cornerRadius = 999;
  applyFill(badge, `${color}-soft`);
  badge.appendChild(text('Label', style, 'Label / Small', color));
  return badge;
}

function taskCardVariant(state: 'Default' | 'Progress' | 'Locked' | 'Done'): ComponentNode {
  const card = figma.createComponent();
  card.name = `State=${state}`;
  card.description = 'Task Card · Vertical Auto Layout · Padding 16px · Gap 12px · 44px drag target';
  card.layoutMode = 'VERTICAL';
  card.primaryAxisSizingMode = 'AUTO';
  card.counterAxisSizingMode = 'FIXED';
  card.itemSpacing = 12;
  card.resize(256, state === 'Progress' ? 160 : state === 'Locked' ? 168 : 152);
  setPadding(card, 16);
  applyFill(card, 'bg/surface');
  setRadius(card, 'radius/lg');
  card.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#29324A'), a: 0.1 }, offset: { x: 0, y: 4 }, radius: 14, spread: 0, visible: true, blendMode: 'NORMAL' }];
  const top = auto('Header', 'HORIZONTAL');
  top.primaryAxisSizingMode = 'AUTO';
  top.counterAxisSizingMode = 'FIXED';
  top.resize(224, 20);
  top.primaryAxisAlignItems = 'SPACE_BETWEEN';
  const category = auto('Badge', 'HORIZONTAL', { padding: [3, 10], fill: 'category/coral-soft', radius: 'radius/full' });
  category.appendChild(text('Badge label', 'API', 'Label / Small', 'category/coral'));
  top.appendChild(category);
  top.appendChild(dragHandle());
  card.appendChild(top);
  card.appendChild(text('Title', '建立使用者註冊 API', 'Label / Medium'));
  card.appendChild(text('Metadata', 'Auth · Backend', 'Body / Small', 'text/secondary'));
  if (state === 'Progress') {
    const progress = auto('Progress', 'HORIZONTAL', { fill: 'border/default', radius: 'radius/full' }); fixed(progress, 120, 6);
    const value = figma.createRectangle(); value.name = 'Progress value'; value.resize(76, 6); value.cornerRadius = 3; applyFill(value, 'flow/active-strong'); progress.appendChild(value); card.appendChild(progress);
  }
  if (state === 'Locked') {
    const lock = auto('Soft lock', 'HORIZONTAL', { gap: 8, padding: [4, 8], fill: 'bg/subtle', radius: 'radius/full' });
    const avatar = figma.createEllipse(); avatar.name = 'Lock owner avatar'; avatar.resize(16, 16); applyFill(avatar, 'flow/done'); lock.appendChild(avatar); lock.appendChild(text('Message', 'Mia 正在移動', 'Body / Small', 'text/secondary')); card.appendChild(lock);
  }
  if (state === 'Done') card.appendChild(text('Completion', '✓　完成於今天', 'Body / Small', 'flow/active-strong'));
  return card;
}

function boardColumnComponent(): ComponentNode {
  const column = figma.createComponent();
  column.name = 'Board Column';
  column.description = 'Vertical Auto Layout · fixed width 280px · Padding 16px · Gap 12px';
  column.layoutMode = 'VERTICAL';
  column.primaryAxisSizingMode = 'FIXED';
  column.counterAxisSizingMode = 'FIXED';
  column.itemSpacing = 12;
  column.resize(280, 680);
  setPadding(column, 16);
  applyFill(column, 'bg/subtle');
  applyStroke(column);
  setRadius(column, 'radius/lg');
  const header = auto('Column header', 'HORIZONTAL');
  header.resize(248, 28);
  header.counterAxisSizingMode = 'FIXED';
  const accent = figma.createRectangle();
  accent.name = 'Status accent';
  accent.resize(4, 28);
  accent.cornerRadius = 2;
  applyFill(accent, 'flow/ready');
  header.appendChild(accent);
  header.appendChild(text('Title', '準備開始', 'Label / Medium'));
  header.appendChild(text('Count', '03', 'Body / Small', 'text/secondary'));
  column.appendChild(header);
  column.appendChild(text('Drop zone', 'Cards are instances on screens', 'Body / Small', 'text/tertiary'));
  return column;
}

type ProjectCardViewport = 'Desktop' | 'Tablet' | 'Mobile';
type ProjectCardState = 'Default' | 'Selected' | 'Expanded';
type ProjectStatus = 'Active' | 'OnHold' | 'Completed';
type ProjectMemberViewport = 'Desktop' | 'Mobile';
type ProjectMemberCandidateState = 'Available' | 'Selected' | 'Joined';
type ProjectAssignableRole = 'EDITOR' | 'VIEWER';
type ProjectAddMemberState = 'Default' | 'Loading' | 'Empty' | 'Error' | 'Processing';

const projectStatusDetails: Record<ProjectStatus, { label: string; color: string; soft: string }> = {
  Active: { label: '進行中', color: 'flow/active-strong', soft: 'flow/active-soft' },
  OnHold: { label: '暫停中', color: 'flow/review', soft: 'flow/review-soft' },
  Completed: { label: '已完成', color: 'flow/done', soft: 'flow/done-soft' },
};

function projectStatusBadge(status: ProjectStatus): FrameNode {
  const details = projectStatusDetails[status];
  const badge = auto('Status badge', 'HORIZONTAL', { gap: 8, padding: [3, 10], fill: details.soft, radius: 'radius/full' });
  const dot = figma.createEllipse();
  dot.name = 'Status dot';
  dot.resize(8, 8);
  applyFill(dot, details.color);
  badge.appendChild(dot);
  badge.appendChild(text('Status label', details.label, 'Label / Small', `category/${status === 'Active' ? 'mint' : status === 'OnHold' ? 'amber' : 'lavender'}`));
  return badge;
}

function projectMemberAvatar(initial: string, size = 32): InstanceNode | FrameNode {
  const avatar = instance(componentVariant('Avatar', `Size=${size}`), 'Project member avatar');
  overrideText(avatar, 'Initial', initial);
  return avatar;
}

function projectMemberRail(initials: string[], size = 32): FrameNode {
  const rail = auto('Member avatars', 'HORIZONTAL', { gap: 4 });
  initials.forEach((initial) => rail.appendChild(projectMemberAvatar(initial, size)));
  return rail;
}

function workspaceColumnsPreview(width: number, height: number): FrameNode {
  const preview = auto('Column summary', 'HORIZONTAL', { gap: 8 });
  fixed(preview, width, height);
  const columnWidth = (width - 24) / 4;
  const fills = ['action/primary-soft', 'flow/active-soft', 'flow/review-soft', 'flow/done-soft'];
  const accents = ['flow/ready', 'flow/active-strong', 'flow/review', 'flow/done'];
  fills.forEach((fillName, index) => {
    const column = auto(`Column ${index + 1}`, 'VERTICAL', { gap: 8, padding: [8], fill: fillName, radius: 'radius/sm' });
    fixed(column, columnWidth, height);
    const accent = figma.createRectangle();
    accent.name = 'Column accent';
    accent.resize(Math.max(columnWidth - 16, 8), 4);
    accent.cornerRadius = 2;
    applyFill(accent, accents[index]);
    const task = figma.createRectangle();
    task.name = 'Task preview';
    task.resize(Math.max(columnWidth - 16, 8), Math.max(height - 36 - (index % 2) * 8, 14));
    task.cornerRadius = 4;
    applyFill(task, 'bg/surface');
    column.appendChild(accent);
    column.appendChild(task);
    preview.appendChild(column);
  });
  return preview;
}

function workspaceTimelinePreview(width: number, labels = false): FrameNode {
  const preview = auto('Timeline summary', 'VERTICAL', { gap: 10 });
  fixed(preview, width, labels ? 54 : 28);
  const track = auto('Timeline track', 'HORIZONTAL');
  fixed(track, width, 16);
  const line = figma.createRectangle();
  line.name = 'Timeline line';
  line.resize(width - 16, 2);
  line.cornerRadius = 1;
  applyFill(line, 'border/strong');
  track.appendChild(line);
  line.layoutPositioning = 'ABSOLUTE';
  line.x = 8;
  line.y = 7;
  ['flow/ready', 'flow/active', 'flow/review', 'flow/done'].forEach((colorName, index) => {
    const dot = figma.createEllipse();
    dot.name = `Milestone ${index + 1}`;
    dot.resize(16, 16);
    applyFill(dot, colorName);
    track.appendChild(dot);
    dot.layoutPositioning = 'ABSOLUTE';
    dot.x = index * ((width - 16) / 3);
    dot.y = 0;
  });
  preview.appendChild(track);
  if (labels) {
    const labelRow = auto('Timeline labels', 'HORIZONTAL');
    fixed(labelRow, width, 18);
    labelRow.primaryAxisAlignItems = 'SPACE_BETWEEN';
    ['需求確認', '建置', '驗收', '上線'].forEach((label) => labelRow.appendChild(text('Milestone label', label, 'Label / Small', 'text/secondary')));
    preview.appendChild(labelRow);
  }
  return preview;
}

function workspaceProgressPreview(width: number): FrameNode {
  const preview = auto('Progress summary', 'VERTICAL', { gap: 8, padding: [12], fill: 'flow/done-soft', radius: 'radius/sm' });
  fixed(preview, width, 52);
  preview.appendChild(text('Progress label', '本週進度', 'Label / Small', 'text/secondary'));
  const track = auto('Progress track', 'HORIZONTAL', { fill: 'border/default', radius: 'radius/full' });
  fixed(track, width - 24, 6);
  const value = figma.createRectangle();
  value.name = 'Progress value';
  value.resize((width - 24) * 0.66, 6);
  value.cornerRadius = 3;
  applyFill(value, 'flow/done');
  track.appendChild(value);
  preview.appendChild(track);
  return preview;
}

function workspaceProjectPreviewVariant(layout: WorkspaceProjectLayout, previewType: WorkspaceProjectPreview): ComponentNode {
  const recent = layout.endsWith('Recent');
  const mobile = layout.startsWith('Mobile');
  const tablet = layout.startsWith('Tablet');
  const width = mobile ? 342 : tablet ? 352 : recent ? 552 : 352;
  const height = recent ? 132 : mobile ? 136 : tablet ? 180 : 212;
  const contentWidth = width - 40;
  const card = figma.createComponent();
  card.name = `Layout=${layout}, Preview=${previewType}`;
  card.description = 'Workspace overview project preview · recent or all-project summary · separate from Project Overview cards';
  card.layoutMode = 'VERTICAL';
  card.primaryAxisSizingMode = 'FIXED';
  card.counterAxisSizingMode = 'FIXED';
  card.itemSpacing = recent ? 12 : 10;
  fixed(card, width, height);
  setPadding(card, 18, 20, 16, 20);
  applyFill(card, 'bg/subtle');
  setRadius(card, 'radius/lg');
  card.effects = tokenStore.shadow?.effects ?? [{ type: 'DROP_SHADOW', color: { ...hex('#29324A'), a: 0.1 }, offset: { x: 0, y: 4 }, radius: 14, spread: 0, visible: true, blendMode: 'NORMAL' }];

  const accentColor = previewType === 'Columns' ? 'flow/ready' : previewType === 'Timeline' ? 'flow/active' : 'flow/done';
  if (recent || mobile) {
    const accent = figma.createRectangle();
    accent.name = 'Project accent';
    accent.resize(4, height);
    accent.cornerRadius = 2;
    applyFill(accent, accentColor);
    card.appendChild(accent);
    accent.layoutPositioning = 'ABSOLUTE';
    accent.x = 0;
    accent.y = 0;
  } else {
    const accent = auto('Project accent', 'HORIZONTAL');
    fixed(accent, width, 4);
    const accentColors = previewType === 'Columns'
      ? ['flow/ready', 'flow/active', 'flow/review', 'flow/done']
      : [accentColor];
    accentColors.forEach((colorName) => {
      const segment = figma.createRectangle();
      segment.name = 'Accent segment';
      segment.resize(width / accentColors.length, 4);
      applyFill(segment, colorName);
      accent.appendChild(segment);
    });
    card.appendChild(accent);
    accent.layoutPositioning = 'ABSOLUTE';
    accent.x = 0;
    accent.y = 0;
  }

  if (recent) {
    const body = auto('Project summary', 'HORIZONTAL', { gap: 16 });
    fixed(body, contentWidth, 66);
    body.primaryAxisAlignItems = 'SPACE_BETWEEN';
    const copy = auto('Project copy', 'VERTICAL', { gap: 4 });
    fixed(copy, mobile ? 196 : tablet ? 210 : 300, 62);
    copy.appendChild(text('Title', 'Flowboard 即時協作', 'Heading / H3'));
    copy.appendChild(text('Description', '主要看板 · WebSocket 練習', 'Body / Small', 'text/secondary'));
    body.appendChild(copy);
    const previewWidth = mobile ? 88 : tablet ? 96 : 184;
    body.appendChild(previewType === 'Timeline'
      ? workspaceTimelinePreview(previewWidth)
      : previewType === 'Progress'
        ? workspaceProgressPreview(previewWidth)
        : workspaceColumnsPreview(previewWidth, mobile ? 52 : 64));
    card.appendChild(body);
    const meta = auto('Recent metadata', 'HORIZONTAL', { gap: 12 });
    meta.appendChild(text('Meta', '9 張卡片 · 剛剛開啟', 'Body / Small', 'text/secondary'));
    card.appendChild(meta);
    return card;
  }

  card.appendChild(text('Title', 'Flowboard 即時協作', 'Heading / H3'));
  card.appendChild(text('Description', '主要看板 · WebSocket 練習', 'Body / Small', 'text/secondary'));
  const previewWidth = contentWidth;
  if (previewType === 'Timeline') card.appendChild(workspaceTimelinePreview(previewWidth, !mobile));
  else if (previewType === 'Progress') card.appendChild(workspaceProgressPreview(previewWidth));
  else card.appendChild(workspaceColumnsPreview(previewWidth, mobile ? 40 : tablet ? 40 : 48));
  if (!mobile) {
    const divider = figma.createRectangle();
    divider.name = 'Divider';
    divider.resize(contentWidth, 1);
    applyFill(divider, 'border/default');
    card.appendChild(divider);
  }
  card.appendChild(text('Meta', previewType === 'Timeline' ? '更新於昨天' : previewType === 'Progress' ? '更新於 8 月 18 日' : '更新於 5 分鐘前', 'Body / Small', 'text/secondary'));
  return card;
}

function projectOverviewCardVariant(viewport: ProjectCardViewport, state: ProjectCardState, status: ProjectStatus): ComponentNode {
  const mobile = viewport === 'Mobile';
  const tablet = viewport === 'Tablet';
  const compact = mobile || tablet;
  const expanded = compact && state === 'Expanded';
  const selected = state === 'Selected' || expanded;
  const cardWidth = mobile ? 342 : tablet ? 720 : 704;
  const compactContentWidth = cardWidth - (mobile ? 40 : 48);
  const card = figma.createComponent();
  card.name = `Viewport=${viewport}, State=${state}, Status=${status}`;
  card.description = compact
    ? `Project Card · ${viewport} · Collapsed cards use Project list data only; expanding loads member detail and reveals the board action`
    : 'Project Card · Desktop · Project status, description, main board preview and updated time';
  card.layoutMode = 'VERTICAL';
  card.primaryAxisSizingMode = 'FIXED';
  card.counterAxisSizingMode = 'FIXED';
  card.itemSpacing = compact ? 10 : 12;
  card.resize(cardWidth, compact ? (expanded ? (tablet ? 330 : 354) : (tablet ? 132 : 148)) : (selected ? 168 : 148));
  setPadding(card, mobile ? 18 : 20, mobile ? 20 : 24, mobile ? 14 : 20, mobile ? 20 : 24);
  applyFill(card, selected ? 'bg/surface' : 'bg/subtle');
  applyStroke(card, selected ? 'action/primary' : 'border/default', selected ? 2 : 1);
  setRadius(card, 'radius/lg');
  if (selected) {
    card.effects = tokenStore.shadow?.effects ?? [{ type: 'DROP_SHADOW', color: { ...hex('#29324A'), a: 0.1 }, offset: { x: 0, y: 4 }, radius: 14, spread: 0, visible: true, blendMode: 'NORMAL' }];
  }

  card.appendChild(projectStatusBadge(status));

  if (compact) {
    card.appendChild(text('Title', 'Flowboard 即時協作', 'Heading / H3'));
    card.appendChild(text('Description', 'Socket.IO 通知與多人 Kanban 協作。', 'Body / Small', 'text/secondary'));
    if (!expanded) {
      const footer = auto('Expand member details', 'HORIZONTAL', { gap: 8 });
      fixed(footer, compactContentWidth, 20);
      footer.primaryAxisAlignItems = 'SPACE_BETWEEN';
      footer.appendChild(text('Updated', '更新於昨天', 'Body / Small', 'text/secondary'));
      footer.appendChild(icon('Chevron down', '<path d="m6 9 6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', 16, 'text/secondary'));
      card.appendChild(footer);
      return card;
    }

    const divider = figma.createRectangle();
    divider.name = 'Member detail divider';
    divider.resize(compactContentWidth, 1);
    applyFill(divider, 'border/default');
    card.appendChild(divider);
    card.appendChild(text('Member detail label', '專案成員 · 展開後載入', 'Label / Small', 'text/secondary'));
    const memberRows: Array<[string, string, string]> = [['J', 'Jeffery', '加入於 9 月 13 日'], ['M', 'Mina', '加入於 9 月 13 日'], ['A', 'Alex', '加入於 9 月 14 日'], ['L', 'Lena', '加入於 9 月 14 日']];
    const createMemberRow = ([initial, name, joinedAt]: [string, string, string], width: number) => {
      const row = auto(`Member / ${name}`, 'HORIZONTAL', { gap: 12 });
      fixed(row, width, 32);
      row.appendChild(projectMemberAvatar(initial, 32));
      const copy = auto('Member copy', 'VERTICAL', { gap: 0 });
      copy.appendChild(text('Display name', name, 'Label / Small'));
      copy.appendChild(text('Joined at', joinedAt, 'Body / Small', 'text/secondary'));
      row.appendChild(copy);
      return row;
    };
    if (tablet) {
      const grid = auto('Tablet member grid', 'HORIZONTAL', { gap: 24 });
      const left = auto('Member column 1', 'VERTICAL', { gap: 12 });
      const right = auto('Member column 2', 'VERTICAL', { gap: 12 });
      memberRows.slice(0, 2).forEach((member) => left.appendChild(createMemberRow(member, 324)));
      memberRows.slice(2).forEach((member) => right.appendChild(createMemberRow(member, 324)));
      grid.appendChild(left);
      grid.appendChild(right);
      card.appendChild(grid);
    } else {
      memberRows.forEach((member) => card.appendChild(createMemberRow(member, compactContentWidth)));
    }
    const actions = auto('Project actions', 'HORIZONTAL', { gap: 12 });
    fixed(actions, compactContentWidth, mobile ? 48 : 44);
    const actionWidth = (compactContentWidth - 12) / 2;
    actions.appendChild(projectOverviewAction('Outline', '管理成員', 'Manage members', actionWidth));
    actions.appendChild(projectOverviewAction('Primary', '進入看板', 'Enter board', actionWidth));
    card.appendChild(actions);
    return card;
  }

  const content = auto('Project content', 'HORIZONTAL', { gap: 16 });
  content.resize(656, 72);
  const copy = auto('Project copy', 'VERTICAL', { gap: 8 });
  fixed(copy, 500, 72);
  copy.appendChild(text('Title', 'Flowboard 即時協作', 'Heading / H3'));
  copy.appendChild(text('Description', 'Socket.IO 即時通知與多人 Kanban 協作練習。', 'Body / Small', 'text/secondary'));
  content.appendChild(copy);

  const preview = auto('Board preview', 'HORIZONTAL', { gap: 8, padding: [14], fill: 'bg/subtle', radius: 'radius/md' });
  fixed(preview, 120, 72);
  ['action/primary-soft', 'flow/active-soft', 'flow/review-soft', 'flow/done-soft'].forEach((colorName, index) => {
    const column = figma.createRectangle();
    column.name = `Board preview column ${index + 1}`;
    column.resize(18, index % 2 === 0 ? 44 : 32);
    column.cornerRadius = 5;
    applyFill(column, colorName);
    preview.appendChild(column);
  });
  content.appendChild(preview);
  card.appendChild(content);

  const meta = auto('Project metadata', 'HORIZONTAL', { gap: 8 });
  meta.appendChild(text('Board label', '主要看板', 'Body / Small', 'text/secondary'));
  meta.appendChild(text('Board name', '產品交付看板', 'Label / Medium'));
  meta.appendChild(text('Updated', '更新於 5 分鐘前', 'Body / Small', 'text/secondary'));
  card.appendChild(meta);
  return card;
}

function selectedProjectMembersComponent(): ComponentNode {
  const panel = figma.createComponent();
  panel.name = 'Selected Project Members';
  panel.description = 'Project overview master-detail panel · ProjectMember displayName, avatarUrl and joinedAt only';
  panel.layoutMode = 'VERTICAL';
  panel.primaryAxisSizingMode = 'FIXED';
  panel.counterAxisSizingMode = 'FIXED';
  panel.itemSpacing = 16;
  panel.resize(392, 516);
  setPadding(panel, 30, 24, 24, 24);
  applyFill(panel, 'bg/surface');
  setRadius(panel, 'radius/xl');
  panel.effects = tokenStore.shadow?.effects ?? [{ type: 'DROP_SHADOW', color: { ...hex('#29324A'), a: 0.1 }, offset: { x: 0, y: 4 }, radius: 14, spread: 0, visible: true, blendMode: 'NORMAL' }];

  const accent = figma.createRectangle();
  accent.name = 'Selection accent';
  accent.resize(344, 6);
  accent.cornerRadius = 3;
  applyFill(accent, 'action/primary');
  panel.insertChild(0, accent);

  panel.appendChild(text('Eyebrow', '已選取的專案', 'Label / Small', 'text/secondary'));
  panel.appendChild(text('Title', 'Flowboard 即時協作', 'Heading / H3'));
  panel.appendChild(text('Member count', '4 位成員', 'Body / Small', 'text/secondary'));
  panel.appendChild(text('Section label', '專案成員', 'Label / Small', 'text/secondary'));

  [['J', 'Jeffery', '加入於 9 月 13 日'], ['M', 'Mina', '加入於 9 月 13 日'], ['A', 'Alex', '加入於 9 月 14 日'], ['L', 'Lena', '加入於 9 月 14 日']].forEach(([initial, name, joinedAt]) => {
    const row = auto(`Member / ${name}`, 'HORIZONTAL', { gap: 16 });
    fixed(row, 344, 48);
    row.appendChild(projectMemberAvatar(initial, 40));
    const copy = auto('Member copy', 'VERTICAL', { gap: 2 });
    copy.appendChild(text('Display name', name, 'Label / Medium'));
    copy.appendChild(text('Joined at', joinedAt, 'Body / Small', 'text/secondary'));
    row.appendChild(copy);
    panel.appendChild(row);
  });

  const actions = auto('Project actions', 'HORIZONTAL', { gap: 8 });
  const manage = instance(componentVariant('Button', 'Outline'), 'Manage members');
  fixed(manage, 164, 44);
  overrideText(manage, 'Label', '管理成員');
  const enter = instance(componentVariant('Button', 'Primary'), 'Enter board');
  fixed(enter, 168, 44);
  overrideText(enter, 'Label', '進入看板');
  actions.appendChild(manage);
  actions.appendChild(enter);
  panel.appendChild(actions);
  return panel;
}

function dialogComponent(): ComponentNode {
  const dialog = figma.createComponent();
  dialog.name = 'Dialog';
  dialog.description = 'shadcn-vue/DialogContent · Vertical Auto Layout · Padding 32px · modal content container';
  dialog.layoutMode = 'VERTICAL';
  dialog.primaryAxisSizingMode = 'AUTO';
  dialog.counterAxisSizingMode = 'FIXED';
  dialog.itemSpacing = 24;
  dialog.resize(600, 440);
  setPadding(dialog, 32);
  applyFill(dialog, 'bg/surface');
  setRadius(dialog, 'radius/xl');
  dialog.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#29324A'), a: 0.1 }, offset: { x: 0, y: 4 }, radius: 14, spread: 0, visible: true, blendMode: 'NORMAL' }];
  dialog.appendChild(text('Title', '新增卡片', 'Heading / H2'));
  dialog.appendChild(text('Body', 'Dialog body is composed from Input and Button instances on a screen.', 'Body / Medium', 'text/secondary'));
  return dialog;
}

function workspaceInviteDialogComponent(mobile = false): ComponentNode {
  const width = mobile ? 358 : 520;
  const padding = mobile ? 24 : 32;
  const contentWidth = width - padding * 2;
  const dialog = figma.createComponent();
  dialog.name = `Workspace Invite Dialog / ${mobile ? 'Mobile' : 'Desktop'}`;
  dialog.description = 'shadcn-vue/DialogContent · common/Input · shadcn-vue/Button · Workspace invitation flow';
  dialog.layoutMode = 'VERTICAL';
  dialog.primaryAxisSizingMode = 'AUTO';
  dialog.counterAxisSizingMode = 'FIXED';
  dialog.itemSpacing = 20;
  dialog.resize(width, 480);
  setPadding(dialog, padding);
  applyFill(dialog, 'bg/surface');
  setRadius(dialog, 'radius/xl');
  dialog.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#111827'), a: 0.2 }, offset: { x: 0, y: 16 }, radius: 24, spread: 0, visible: true, blendMode: 'NORMAL' }];

  const header = auto('Dialog header', 'VERTICAL', { gap: 8 });
  header.resize(contentWidth, 82);
  header.counterAxisSizingMode = 'FIXED';
  const titleRow = auto('Title row', 'HORIZONTAL');
  fixed(titleRow, contentWidth, 40);
  titleRow.primaryAxisAlignItems = 'SPACE_BETWEEN';
  titleRow.counterAxisAlignItems = 'CENTER';
  titleRow.appendChild(text('Title', '邀請工作區成員', 'Heading / H2'));
  const close = auto('Close button', 'HORIZONTAL', { fill: 'bg/subtle', radius: 'radius/md' });
  fixed(close, 40, 40);
  close.primaryAxisAlignItems = 'CENTER';
  close.counterAxisAlignItems = 'CENTER';
  close.appendChild(icon('Close icon', '<path d="M5 5l14 14M19 5 5 19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 18));
  titleRow.appendChild(close);
  header.appendChild(titleRow);
  const description = text('Description', mobile
    ? '輸入已註冊的電子郵件，邀請會出現在對方的通知中心。'
    : '輸入已註冊 Flowboard 的電子郵件，邀請會出現在對方的通知中心。', 'Body / Medium', 'text/secondary');
  description.textAutoResize = 'HEIGHT';
  description.resize(contentWidth, 44);
  header.appendChild(description);
  dialog.appendChild(header);

  const workspace = auto('Workspace context', 'HORIZONTAL', { gap: 12, padding: [12], fill: 'bg/subtle', stroke: 'border/default', radius: 'radius/lg' });
  fixed(workspace, contentWidth, 76);
  workspace.counterAxisAlignItems = 'CENTER';
  const mark = auto('Workspace avatar', 'HORIZONTAL', { fill: 'action/primary', radius: 'radius/lg' });
  fixed(mark, 48, 48);
  mark.primaryAxisAlignItems = 'CENTER';
  mark.counterAxisAlignItems = 'CENTER';
  mark.appendChild(text('Workspace initial', '無', 'Heading / H3', 'text/on-dark'));
  workspace.appendChild(mark);
  const workspaceCopy = auto('Workspace copy', 'VERTICAL', { gap: 2 });
  workspaceCopy.appendChild(text('Workspace name', '無限有限公司', 'Label / Medium'));
  workspaceCopy.appendChild(text('Workspace hint', mobile ? '將以「成員」身分加入' : '邀請接受後才會加入成員列表', 'Body / Small', 'text/secondary'));
  workspace.appendChild(workspaceCopy);
  if (!mobile) {
    const role = auto('Role badge', 'HORIZONTAL', { padding: [6, 10], fill: 'action/primary-soft', radius: 'radius/full' });
    role.appendChild(text('Role', '成員 MEMBER', 'Label / Small', 'category/coral'));
    workspace.appendChild(role);
  }
  dialog.appendChild(workspace);

  const inputField = instance(componentVariant('Input', 'Focused'), 'Input');
  inputField.resize(contentWidth, 106);
  overrideText(inputField, 'Label', '電子郵件 *');
  overrideText(inputField, 'Value', 'member@example.com');
  overrideText(inputField, 'Helper', mobile ? '僅能邀請已註冊的 Flowboard 使用者。' : '目前僅能邀請已註冊的 Flowboard 使用者。');
  dialog.appendChild(inputField);

  const divider = figma.createRectangle();
  divider.name = 'Divider';
  divider.resize(contentWidth, 1);
  applyFill(divider, 'border/default');
  dialog.appendChild(divider);

  const actions = auto('Dialog footer', 'HORIZONTAL', { gap: 12 });
  fixed(actions, contentWidth, mobile ? 48 : 44);
  actions.primaryAxisAlignItems = 'MAX';
  const cancel = instance(componentVariant('Button', 'Outline'), 'Cancel button');
  const submit = instance(componentVariant('Button', 'Primary'), 'Submit button');
  overrideText(cancel, 'Label', '取消');
  overrideText(submit, 'Label', '傳送邀請');
  if (mobile) {
    fixed(cancel, 149, 48);
    fixed(submit, 149, 48);
  }
  actions.appendChild(cancel);
  actions.appendChild(submit);
  dialog.appendChild(actions);
  return dialog;
}

function projectMemberCandidateVariant(
  viewport: ProjectMemberViewport,
  state: ProjectMemberCandidateState,
): ComponentNode {
  const mobile = viewport === 'Mobile';
  const width = mobile ? 310 : 536;
  const row = figma.createComponent();
  row.name = `Viewport=${viewport}, State=${state}`;
  row.description = 'Workspace member candidate · selectable by workspaceMemberId · joined members are disabled';
  row.layoutMode = 'HORIZONTAL';
  row.primaryAxisSizingMode = 'FIXED';
  row.counterAxisSizingMode = 'FIXED';
  row.primaryAxisAlignItems = 'SPACE_BETWEEN';
  row.counterAxisAlignItems = 'CENTER';
  row.itemSpacing = 12;
  fixed(row, width, mobile ? 50 : 52);
  setPadding(row, mobile ? 8 : 6, 12);
  applyFill(row, state === 'Selected' ? 'action/primary-soft' : state === 'Joined' ? 'bg/subtle' : 'bg/surface');
  applyStroke(row, state === 'Selected' ? 'action/primary' : 'border/default', state === 'Selected' ? 2 : 1);
  setRadius(row, 'radius/md');
  if (state === 'Joined') row.opacity = 0.68;

  const identity = auto('Member identity', 'HORIZONTAL', { gap: 12 });
  identity.counterAxisAlignItems = 'CENTER';
  const avatar = instance(componentVariant('Avatar', mobile ? 'Size=32' : 'Size=40'), 'Member avatar');
  overrideText(avatar, 'Initial', state === 'Joined' ? 'J' : state === 'Selected' ? 'M' : 'A');
  identity.appendChild(avatar);
  const copy = auto('Member copy', 'VERTICAL', { gap: 1 });
  copy.appendChild(text('Display name', state === 'Joined' ? 'Jeffery' : state === 'Selected' ? 'Mina' : 'Alex', 'Label / Medium'));
  copy.appendChild(text('Member status', state === 'Joined' ? '已是專案成員 · OWNER' : '工作區成員', 'Body / Small', 'text/secondary'));
  identity.appendChild(copy);
  row.appendChild(identity);

  if (state === 'Joined') {
    const badge = auto('Joined badge', 'HORIZONTAL', { padding: [4, 8], fill: 'bg/canvas', radius: 'radius/full' });
    badge.appendChild(text('Joined label', '已加入', 'Label / Small', 'text/secondary'));
    row.appendChild(badge);
  } else {
    const control = auto('Selection control', 'HORIZONTAL', {
      fill: state === 'Selected' ? 'action/primary' : 'bg/surface',
      stroke: state === 'Selected' ? 'action/primary' : 'border/strong',
      radius: 'radius/full',
    });
    fixed(control, 24, 24);
    control.primaryAxisAlignItems = 'CENTER';
    control.counterAxisAlignItems = 'CENTER';
    if (state === 'Selected') control.appendChild(text('Selection check', '✓', 'Label / Small', 'text/on-dark'));
    row.appendChild(control);
  }
  return row;
}

function projectRoleOptionVariant(
  viewport: ProjectMemberViewport,
  role: ProjectAssignableRole,
  selected: boolean,
): ComponentNode {
  const mobile = viewport === 'Mobile';
  const option = figma.createComponent();
  option.name = `Viewport=${viewport}, Role=${role}, Selected=${selected ? 'True' : 'False'}`;
  option.description = 'Assignable project role option · OWNER is intentionally excluded';
  option.layoutMode = 'HORIZONTAL';
  option.primaryAxisSizingMode = 'FIXED';
  option.counterAxisSizingMode = 'FIXED';
  option.primaryAxisAlignItems = 'SPACE_BETWEEN';
  option.counterAxisAlignItems = 'CENTER';
  fixed(option, mobile ? 149 : 260, mobile ? 62 : 58);
  setPadding(option, 10, 12);
  applyFill(option, selected ? 'action/primary-soft' : 'bg/surface');
  applyStroke(option, selected ? 'action/primary' : 'border/default', selected ? 2 : 1);
  setRadius(option, 'radius/md');

  const copy = auto('Role copy', 'VERTICAL', { gap: 2 });
  copy.appendChild(text('Role label', role, 'Label / Medium'));
  copy.appendChild(text('Role description', role === 'EDITOR' ? '可編輯看板' : '僅能查看', 'Body / Small', 'text/secondary'));
  option.appendChild(copy);
  const radio = auto('Role radio', 'HORIZONTAL', {
    fill: selected ? 'action/primary' : 'bg/surface',
    stroke: selected ? 'action/primary' : 'border/strong',
    radius: 'radius/full',
  });
  fixed(radio, 20, 20);
  radio.primaryAxisAlignItems = 'CENTER';
  radio.counterAxisAlignItems = 'CENTER';
  if (selected) {
    const dot = figma.createEllipse();
    dot.name = 'Selected dot';
    dot.resize(8, 8);
    applyFill(dot, 'text/on-dark');
    radio.appendChild(dot);
  }
  option.appendChild(radio);
  return option;
}

function projectAddMemberSearch(width: number, state: ProjectAddMemberState): FrameNode {
  const search = auto('Member search', 'HORIZONTAL', { gap: 10, padding: [12, 14], fill: 'bg/surface', stroke: state === 'Error' ? 'feedback/danger' : 'border/default', radius: 'radius/md' });
  fixed(search, width, 46);
  search.counterAxisAlignItems = 'CENTER';
  search.appendChild(icon('Search icon', '<circle cx="11" cy="11" r="7" stroke="currentColor" stroke-width="2"/><path d="m16 16 5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 18, 'text/secondary'));
  search.appendChild(text('Search value', state === 'Empty' ? '不存在的成員' : '搜尋工作區成員', 'Body / Medium', state === 'Empty' ? 'text/primary' : 'text/tertiary'));
  return search;
}

function projectMemberSkeleton(width: number): FrameNode {
  const row = auto('Candidate skeleton', 'HORIZONTAL', { gap: 12, padding: [8, 12], fill: 'bg/subtle', radius: 'radius/md' });
  fixed(row, width, 52);
  row.counterAxisAlignItems = 'CENTER';
  const avatar = figma.createEllipse(); avatar.name = 'Avatar skeleton'; avatar.resize(36, 36); applyFill(avatar, 'border/default'); row.appendChild(avatar);
  const copy = auto('Copy skeleton', 'VERTICAL', { gap: 6 });
  const title = figma.createRectangle(); title.name = 'Name skeleton'; title.resize(116, 10); title.cornerRadius = 5; applyFill(title, 'border/default');
  const meta = figma.createRectangle(); meta.name = 'Meta skeleton'; meta.resize(84, 8); meta.cornerRadius = 4; applyFill(meta, 'bg/canvas');
  copy.appendChild(title); copy.appendChild(meta); row.appendChild(copy);
  return row;
}

function projectAddMemberDialogVariant(
  viewport: ProjectMemberViewport,
  state: ProjectAddMemberState,
): ComponentNode {
  const mobile = viewport === 'Mobile';
  const width = mobile ? 358 : 600;
  const height = mobile ? 776 : 736;
  const padding = mobile ? 24 : 32;
  const contentWidth = width - padding * 2;
  const dialog = figma.createComponent();
  dialog.name = `Viewport=${viewport}, State=${state}`;
  dialog.description = 'Add project member · single selection from workspace members · submits workspaceMemberId with EDITOR or VIEWER';
  dialog.layoutMode = 'VERTICAL';
  dialog.primaryAxisSizingMode = 'FIXED';
  dialog.counterAxisSizingMode = 'FIXED';
  dialog.primaryAxisAlignItems = 'SPACE_BETWEEN';
  fixed(dialog, width, height);
  setPadding(dialog, padding);
  applyFill(dialog, 'bg/surface');
  setRadius(dialog, 'radius/xl');
  dialog.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#111827'), a: 0.22 }, offset: { x: 0, y: 18 }, radius: 30, spread: 0, visible: true, blendMode: 'NORMAL' }];

  const header = auto('Dialog header', 'VERTICAL', { gap: 6 });
  fixed(header, contentWidth, mobile ? 66 : 64);
  const titleRow = auto('Title row', 'HORIZONTAL');
  fixed(titleRow, contentWidth, 34);
  titleRow.primaryAxisAlignItems = 'SPACE_BETWEEN';
  titleRow.counterAxisAlignItems = 'CENTER';
  titleRow.appendChild(text('Title', '新增專案成員', 'Heading / H2'));
  const close = auto('Close button', 'HORIZONTAL', { fill: 'bg/subtle', radius: 'radius/md' });
  fixed(close, 34, 34); close.primaryAxisAlignItems = 'CENTER'; close.counterAxisAlignItems = 'CENTER';
  close.appendChild(icon('Close icon', '<path d="M5 5l14 14M19 5 5 19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 18));
  titleRow.appendChild(close); header.appendChild(titleRow);
  header.appendChild(text('Description', '從「Jeffery 的工作區」選擇成員加入此專案。', 'Body / Small', 'text/secondary'));
  dialog.appendChild(header);

  const context = auto('Project context', 'HORIZONTAL', { gap: 12, padding: [10, 12], fill: 'bg/subtle', stroke: 'border/default', radius: 'radius/lg' });
  fixed(context, contentWidth, mobile ? 58 : 64); context.counterAxisAlignItems = 'CENTER';
  const mark = auto('Project mark', 'HORIZONTAL', { fill: 'action/primary', radius: 'radius/md' });
  fixed(mark, 40, 40); mark.primaryAxisAlignItems = 'CENTER'; mark.counterAxisAlignItems = 'CENTER'; mark.appendChild(text('Project initial', 'F', 'Label / Medium', 'text/on-dark'));
  context.appendChild(mark);
  const contextCopy = auto('Project copy', 'VERTICAL', { gap: 2 });
  contextCopy.appendChild(text('Project name', 'Flowboard 即時協作', 'Label / Medium'));
  contextCopy.appendChild(text('Project hint', '目前 4 位專案成員', 'Body / Small', 'text/secondary'));
  context.appendChild(contextCopy); dialog.appendChild(context);

  const searchSection = auto('Search section', 'VERTICAL', { gap: 6 });
  searchSection.appendChild(text('Search label', '工作區成員', 'Label / Small', 'text/secondary'));
  searchSection.appendChild(projectAddMemberSearch(contentWidth, state));
  dialog.appendChild(searchSection);

  const body = auto('Dialog body', 'VERTICAL', { gap: 10 });
  fixed(body, contentWidth, mobile ? 400 : 366);
  if (state === 'Loading') {
    body.appendChild(text('Candidate label', '可加入成員', 'Label / Small', 'text/secondary'));
    [0, 1, 2, 3].forEach(() => body.appendChild(projectMemberSkeleton(contentWidth)));
    body.appendChild(text('Loading status', '正在載入工作區成員…', 'Body / Small', 'text/secondary'));
  } else if (state === 'Empty' || state === 'Error') {
    const panel = auto(`${state} state`, 'VERTICAL', { gap: 10, padding: [24], fill: state === 'Error' ? 'feedback/danger-soft' : 'bg/subtle', radius: 'radius/lg' });
    fixed(panel, contentWidth, mobile ? 250 : 220); panel.primaryAxisAlignItems = 'CENTER'; panel.counterAxisAlignItems = 'CENTER';
    panel.appendChild(text('State icon', state === 'Error' ? '!' : '⌕', 'Heading / H1', state === 'Error' ? 'feedback/danger' : 'text/secondary'));
    panel.appendChild(text('State title', state === 'Error' ? '無法載入成員' : '找不到符合的成員', 'Heading / H3'));
    panel.appendChild(text('State description', state === 'Error' ? '請檢查網路後重新嘗試。' : '請調整關鍵字，或確認對方已加入工作區。', 'Body / Small', 'text/secondary'));
    if (state === 'Error') {
      const retry = instance(componentVariant('Button', 'Outline'), 'Retry button'); overrideText(retry, 'Label', '重新載入'); panel.appendChild(retry);
    }
    body.appendChild(panel);
  } else {
    body.appendChild(text('Candidate label', '可加入成員', 'Label / Small', 'text/secondary'));
    const candidateStates: ProjectMemberCandidateState[] = ['Joined', 'Selected', 'Available', 'Joined'];
    candidateStates.forEach((candidateState, index) => {
      const candidate = instance(componentVariant('Project Member Candidate', `Viewport=${viewport}, State=${candidateState}`), `Candidate ${index + 1}`);
      if (index === 3) {
        overrideText(candidate, 'Initial', 'L'); overrideText(candidate, 'Display name', 'Lena'); overrideText(candidate, 'Member status', '已是專案成員 · EDITOR');
      }
      if (state === 'Processing') candidate.opacity = 0.62;
      body.appendChild(candidate);
    });
    body.appendChild(text('Role section label', '專案角色', 'Label / Small', 'text/secondary'));
    const roles = auto('Project roles', 'HORIZONTAL', { gap: 12 });
    (['EDITOR', 'VIEWER'] as const).forEach((role) => roles.appendChild(instance(componentVariant('Project Role Option', `Viewport=${viewport}, Role=${role}, Selected=${role === 'EDITOR' ? 'True' : 'False'}`), `${role} role`)));
    if (state === 'Processing') roles.opacity = 0.62;
    body.appendChild(roles);
  }
  dialog.appendChild(body);

  const footer = auto('Dialog footer', 'HORIZONTAL', { gap: 12 });
  fixed(footer, contentWidth, mobile ? 48 : 44); footer.primaryAxisAlignItems = 'MAX';
  const cancel = instance(componentVariant('Button', 'Outline'), 'Cancel button'); overrideText(cancel, 'Label', '取消');
  const submit = instance(componentVariant('Button', 'Primary'), 'Submit button'); overrideText(submit, 'Label', state === 'Processing' ? '新增中…' : '新增成員');
  if (mobile) { fixed(cancel, 149, 48); fixed(submit, 149, 48); }
  if (state === 'Loading' || state === 'Empty' || state === 'Error' || state === 'Processing') submit.opacity = 0.5;
  footer.appendChild(cancel); footer.appendChild(submit); dialog.appendChild(footer);
  return dialog;
}

function notificationTriggerVariant(state: 'Default' | 'Unread' | 'Open'): ComponentNode {
  const trigger = figma.createComponent();
  trigger.name = `State=${state}`;
  trigger.description = 'shadcn-vue/DropdownMenuTrigger · Badge · 40×40 notification control';
  trigger.resize(40, 40);
  trigger.layoutMode = 'NONE';
  applyFill(trigger, state === 'Open' ? 'bg/subtle' : 'bg/dark');
  setRadius(trigger, 'radius/md');
  const bell = icon(
    'Bell icon',
    '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    20,
    state === 'Open' ? 'text/primary' : 'text/on-dark',
  );
  bell.x = 10;
  bell.y = 10;
  trigger.appendChild(bell);
  if (state !== 'Default') {
    const badge = auto('Unread badge', 'HORIZONTAL', { fill: 'action/primary', radius: 'radius/full' });
    fixed(badge, 18, 18);
    badge.primaryAxisAlignItems = 'CENTER';
    badge.counterAxisAlignItems = 'CENTER';
    badge.appendChild(text('Count', '2', 'Label / Small', 'text/on-dark'));
    badge.x = 24;
    badge.y = -4;
    trigger.appendChild(badge);
  }
  return trigger;
}

function notificationReadActionVariant(
  viewport: NotificationViewport,
  scope: NotificationReadScope,
  state: NotificationReadState,
): ComponentNode {
  const mobile = viewport === 'Mobile';
  const compact = scope === 'Single';
  const width = compact ? (mobile ? 44 : 40) : (mobile ? 138 : 132);
  const height = compact ? (mobile ? 44 : 40) : 32;
  const action = figma.createComponent();
  action.name = `Viewport=${viewport}, Scope=${scope}, State=${state}`;
  action.description = compact
    ? 'Notification single read action · aria-label: 標記為已讀 · Desktop tooltip / Mobile 44px touch target'
    : 'Notification bulk read action · aria-live completion feedback · disabled while processing';
  action.layoutMode = 'HORIZONTAL';
  action.primaryAxisAlignItems = 'CENTER';
  action.counterAxisAlignItems = 'CENTER';
  action.itemSpacing = 6;
  fixed(action, width, height);
  setPadding(action, compact ? 8 : 6, compact ? 8 : 10);
  setRadius(action, 'radius/md');

  const tone = state === 'Complete'
    ? 'category/mint'
    : state === 'Error'
      ? 'feedback/danger'
      : 'text/secondary';
  const background = state === 'Complete'
    ? 'category/mint-soft'
    : state === 'Error'
      ? 'feedback/danger-soft'
      : 'bg/surface';
  applyFill(action, background);
  applyStroke(action, state === 'Error' ? 'feedback/danger' : 'border/default');
  if (state === 'Processing') action.opacity = 0.58;

  const iconBody = state === 'Processing'
    ? '<path d="M12 3a9 9 0 1 0 9 9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    : state === 'Error'
      ? '<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2"/><path d="M12 7v6M12 17h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
      : '<path d="m2 8 4 4L14 4M10 12l2 2 6-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
  const iconViewBox = state === 'Processing' || state === 'Error' ? '0 0 24 24' : '0 0 20 20';
  action.appendChild(icon('Read action icon', iconBody, compact ? 18 : 16, tone, iconViewBox));

  if (!compact) {
    const label = state === 'Processing'
      ? '處理中'
      : state === 'Complete'
        ? '已全部讀取'
        : state === 'Error'
          ? scope === 'All' ? '全部設為已讀' : '再試一次'
          : '全部設為已讀';
    action.appendChild(text('Action label', label, 'Label / Small', tone === 'text/secondary' ? 'text/primary' : tone));
  }
  return action;
}

function notificationItemVariant(viewport: NotificationViewport, state: 'Unread' | 'Read'): ComponentNode {
  const mobile = viewport === 'Mobile';
  const width = mobile ? 326 : 368;
  const height = state === 'Unread' ? (mobile ? 142 : 132) : (mobile ? 116 : 108);
  const actionWidth = mobile ? 44 : 40;
  const item = figma.createComponent();
  item.name = `Viewport=${viewport}, State=${state}`;
  item.description = 'Notification item · content action and read action are independent targets · Type routes the content action only';
  item.layoutMode = 'HORIZONTAL';
  item.itemSpacing = 12;
  item.counterAxisAlignItems = 'MIN';
  fixed(item, width, height);
  setPadding(item, 14);
  applyFill(item, state === 'Unread' ? 'action/primary-soft' : 'bg/surface');
  applyStroke(item, state === 'Unread' ? 'action/primary' : 'border/default');
  setRadius(item, 'radius/lg');

  const contentWidth = width - 28 - (state === 'Unread' ? actionWidth + 12 : 0);
  const contentAction = auto('Content action · opens domain UI', 'HORIZONTAL', { gap: 12 });
  fixed(contentAction, contentWidth, height - 28);
  contentAction.counterAxisAlignItems = 'MIN';

  const avatar = auto('Actor avatar', 'HORIZONTAL', { fill: state === 'Unread' ? 'action/primary' : 'flow/active', radius: 'radius/full' });
  fixed(avatar, 40, 40);
  avatar.primaryAxisAlignItems = 'CENTER';
  avatar.counterAxisAlignItems = 'CENTER';
  avatar.appendChild(text('Actor initial', state === 'Unread' ? 'J' : 'M', 'Label / Medium', state === 'Unread' ? 'text/on-dark' : 'text/primary'));
  contentAction.appendChild(avatar);

  const copyWidth = contentWidth - 40 - 24 - 20;
  const copy = auto('Notification copy', 'VERTICAL', { gap: 6 });
  fixed(copy, copyWidth, height - 28);
  const eyebrow = text('Type label', state === 'Unread' ? '工作區邀請' : '工作區動態', 'Label / Small', state === 'Unread' ? 'category/coral' : 'text/secondary');
  copy.appendChild(eyebrow);
  const titleNode = text('Notification title', state === 'Unread'
    ? 'Mia 邀請你加入「產品開發中心」'
    : 'Flowboard 即時協作有 2 項更新', 'Label / Medium');
  titleNode.textAutoResize = 'HEIGHT';
  titleNode.resize(copyWidth, state === 'Unread' ? 42 : 22);
  copy.appendChild(titleNode);
  if (state === 'Unread') {
    const body = text('Notification body', '點擊查看邀請內容與回覆選項', 'Body / Small', 'text/secondary');
    body.textAutoResize = 'HEIGHT';
    body.resize(copyWidth, 36);
    copy.appendChild(body);
  }
  copy.appendChild(text('Created at', state === 'Unread' ? '5 分鐘前' : '昨天 · 已讀', 'Body / Small', 'text/secondary'));
  contentAction.appendChild(copy);
  contentAction.appendChild(icon('Open content chevron', '<path d="m9 18 6-6-6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', 20, 'text/tertiary'));
  item.appendChild(contentAction);

  if (state === 'Unread') {
    const readAction = instance(
      componentVariant('Notification Read Action', `Viewport=${viewport}, Scope=Single, State=Default`),
      'Mark as read action',
    );
    fixed(readAction, actionWidth, actionWidth);
    item.appendChild(readAction);
    readAction.layoutPositioning = 'ABSOLUTE';
    readAction.x = width - actionWidth - 14;
    readAction.y = 14;

    const dot = figma.createEllipse();
    dot.name = 'Unread indicator';
    dot.resize(8, 8);
    applyFill(dot, 'action/primary');
    item.appendChild(dot);
    dot.layoutPositioning = 'ABSOLUTE';
    dot.x = width - actionWidth - 28;
    dot.y = 18;
  }
  return item;
}

function responseAction(
  style: 'Primary' | 'Outline',
  label: string,
  width: number,
  height: number,
  disabled = false,
): InstanceNode | FrameNode {
  const action = instance(componentVariant('Button', style), `${label} button`);
  overrideText(action, 'Label', label);
  fixed(action, width, height);
  if (disabled) action.opacity = 0.5;
  return action;
}

function workspaceInvitationDetailDialogVariant(
  viewport: NotificationViewport,
  state: InvitationDetailState,
): ComponentNode {
  const mobile = viewport === 'Mobile';
  const width = mobile ? 358 : 520;
  const height = mobile ? 570 : 456;
  const contentWidth = width - 48;
  const response = figma.createComponent();
  response.name = `Viewport=${viewport}, State=${state}`;
  response.description = 'Workspace Invitation Detail Dialog · loaded by notificationId · domain response state is independent from Notification read state';
  response.layoutMode = 'VERTICAL';
  response.primaryAxisAlignItems = 'SPACE_BETWEEN';
  response.itemSpacing = mobile ? 16 : 14;
  fixed(response, width, height);
  setPadding(response, 24);
  applyFill(response, 'bg/surface');
  applyStroke(response, 'border/default');
  setRadius(response, 'radius/xl');
  response.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#29324A'), a: 0.2 }, offset: { x: 0, y: 16 }, radius: 32, spread: 0, visible: true, blendMode: 'NORMAL' }];

  const accent = figma.createRectangle();
  accent.name = 'Dialog accent';
  accent.resize(width, 6);
  applyFill(accent, 'action/primary');
  response.appendChild(accent);
  accent.layoutPositioning = 'ABSOLUTE';
  accent.x = 0;
  accent.y = 0;

  const header = auto('Invitation header', 'HORIZONTAL', { gap: 12 });
  fixed(header, contentWidth, 48);
  header.primaryAxisAlignItems = 'SPACE_BETWEEN';
  header.counterAxisAlignItems = 'CENTER';
  const identity = auto('Inviter identity', 'HORIZONTAL', { gap: 12 });
  identity.counterAxisAlignItems = 'CENTER';
  const avatar = auto('Inviter avatar', 'HORIZONTAL', {
    fill: state === 'Accepted' ? 'category/mint-soft' : state === 'Declined' ? 'bg/subtle' : state === 'Unavailable' ? 'flow/review-soft' : 'action/primary-soft',
    radius: 'radius/full',
  });
  fixed(avatar, 40, 40);
  avatar.primaryAxisAlignItems = 'CENTER';
  avatar.counterAxisAlignItems = 'CENTER';
  if (state === 'Accepted') {
    avatar.appendChild(icon('Accepted icon', '<path d="m5 12 4 4L19 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', 20, 'category/mint'));
  } else if (state === 'Declined') {
    avatar.appendChild(icon('Declined icon', '<path d="m7 7 10 10M17 7 7 17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 20, 'text/secondary'));
  } else if (state === 'Unavailable') {
    avatar.appendChild(icon('Unavailable icon', '<path d="M12 9v4M12 17h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M10.3 3.7 2.4 17.4A2 2 0 0 0 4.1 20h15.8a2 2 0 0 0 1.7-2.6L13.7 3.7a2 2 0 0 0-3.4 0Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>', 20, 'category/amber'));
  } else if (state === 'Loading') {
    avatar.appendChild(icon('Loading icon', '<path d="M12 3a9 9 0 1 0 9 9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 20, 'category/coral'));
  } else {
    avatar.appendChild(text('Inviter initial', 'M', 'Label / Medium', 'category/coral'));
  }
  identity.appendChild(avatar);
  const heading = auto('Dialog heading', 'VERTICAL', { gap: 2 });
  heading.appendChild(text('Dialog title', state === 'Accepted' ? '邀請已接受' : state === 'Declined' ? '邀請已婉拒' : state === 'Unavailable' ? '這則邀請已無法回覆' : '工作區邀請', 'Heading / H3', state === 'Accepted' ? 'category/mint' : 'text/primary'));
  heading.appendChild(text('Dialog subtitle', state === 'Loading' ? '正在載入邀請內容' : state === 'Responding' ? '正在處理' : state === 'Pending' ? '等待你的回覆' : '已完成回覆', 'Body / Small', 'text/secondary'));
  identity.appendChild(heading);
  header.appendChild(identity);
  header.appendChild(icon('Close dialog', '<path d="m7 7 10 10M17 7 7 17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', mobile ? 24 : 20, 'text/secondary'));
  response.appendChild(header);

  const cardFill = state === 'Accepted' ? 'flow/active-soft' : state === 'Unavailable' ? 'flow/review-soft' : state === 'Declined' ? 'bg/subtle' : 'action/primary-soft';
  const detailCard = auto('Invitation detail card', 'VERTICAL', { gap: 10, padding: [18], fill: cardFill, radius: 'radius/lg' });
  fixed(detailCard, contentWidth, mobile ? 210 : 188);
  if (state === 'Loading') {
    [contentWidth - 72, contentWidth - 136, contentWidth - 104].forEach((skeletonWidth, index) => {
      const skeleton = figma.createRectangle(); skeleton.name = `Detail skeleton ${index + 1}`; skeleton.resize(skeletonWidth, index === 0 ? 18 : 12); skeleton.cornerRadius = 6; applyFill(skeleton, 'border/default'); detailCard.appendChild(skeleton);
    });
  } else {
    detailCard.appendChild(text('Invitation actor', state === 'Accepted' ? '你已加入' : state === 'Declined' ? '你已婉拒加入' : state === 'Responding' ? '正在接受邀請' : state === 'Unavailable' ? '通知歷史紀錄' : 'Mia 邀請你加入', 'Body / Small', 'text/secondary'));
    detailCard.appendChild(text('Workspace name', '產品開發中心', 'Heading / H3'));
    const detailCopy = state === 'Accepted' ? '工作區已加入你的列表。' : state === 'Declined' ? '這則邀請不再提供回覆操作。' : state === 'Responding' ? '請稍候，不需要重複操作。' : state === 'Unavailable' ? '邀請可能已過期或被取消，不再提供接受或婉拒操作。' : '加入後可查看工作區內的專案，並以成員身分參與協作。';
    const detail = text('Invitation detail', detailCopy, 'Body / Small', 'text/secondary'); detail.textAutoResize = 'HEIGHT'; detail.resize(contentWidth - 36, mobile ? 56 : 40); detailCard.appendChild(detail);
    if (state === 'Pending') detailCard.appendChild(text('Invitation meta', '成員 · 7 天後到期', 'Body / Small', 'text/tertiary'));
  }
  response.appendChild(detailCard);

  const divider = figma.createRectangle();
  divider.name = 'Action divider';
  divider.resize(contentWidth, 1);
  applyFill(divider, 'border/default');
  response.appendChild(divider);

  const actionHeight = mobile ? 48 : 44;
  if (state === 'Accepted') {
    response.appendChild(responseAction('Primary', '前往工作區', contentWidth, actionHeight));
  } else if (state === 'Declined') {
    response.appendChild(responseAction('Outline', '關閉', contentWidth, actionHeight));
  } else if (state === 'Unavailable') {
    response.appendChild(responseAction('Outline', '關閉', contentWidth, actionHeight));
  } else if (state === 'Loading') {
    response.appendChild(responseAction('Outline', '載入中', contentWidth, actionHeight, true));
  } else {
    const actions = auto('Invitation actions', mobile ? 'VERTICAL' : 'HORIZONTAL', { gap: mobile ? 12 : 10 });
    const actionWidth = mobile ? contentWidth : (contentWidth - 10) / 2;
    const accept = responseAction('Primary', state === 'Responding' ? '接受中' : '接受邀請', actionWidth, actionHeight, state === 'Responding');
    const decline = responseAction('Outline', '婉拒', actionWidth, actionHeight, state === 'Responding');
    if (mobile) {
      actions.appendChild(accept);
      actions.appendChild(decline);
    } else {
      actions.appendChild(decline);
      actions.appendChild(accept);
    }
    response.appendChild(actions);
  }
  return response;
}

function projectMemberAddedDetailRow(label: string, value: string, width: number): FrameNode {
  const row = auto(`Member detail / ${label}`, 'HORIZONTAL');
  fixed(row, width, 32);
  row.primaryAxisAlignItems = 'SPACE_BETWEEN';
  row.counterAxisAlignItems = 'CENTER';
  row.appendChild(text('Detail label', label, 'Body / Small', 'text/secondary'));
  row.appendChild(text('Detail value', value, 'Label / Medium'));
  return row;
}

function projectMemberAddedNotificationDetailVariant(viewport: NotificationViewport): ComponentNode {
  const mobile = viewport === 'Mobile';
  const width = mobile ? 358 : 520;
  const height = mobile ? 648 : 544;
  const contentWidth = width - (mobile ? 32 : 48);
  const response = figma.createComponent();
  response.name = `Viewport=${viewport}`;
  response.description = 'Project Member Added Notification Detail Dialog · loaded by notificationId · read-only membership result with project navigation';
  response.layoutMode = 'VERTICAL';
  response.primaryAxisAlignItems = 'SPACE_BETWEEN';
  response.itemSpacing = mobile ? 12 : 10;
  fixed(response, width, height);
  setPadding(response, mobile ? 16 : 24);
  applyFill(response, 'bg/surface');
  applyStroke(response, 'border/default');
  setRadius(response, 'radius/xl');
  response.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#29324A'), a: 0.2 }, offset: { x: 0, y: 16 }, radius: 32, spread: 0, visible: true, blendMode: 'NORMAL' }];

  const accent = figma.createRectangle();
  accent.name = 'Dialog accent';
  accent.resize(width, 6);
  applyFill(accent, 'flow/active');
  response.appendChild(accent);
  accent.layoutPositioning = 'ABSOLUTE';
  accent.x = 0;
  accent.y = 0;

  const header = auto('Membership result header', 'HORIZONTAL', { gap: 12 });
  fixed(header, contentWidth, 48);
  header.primaryAxisAlignItems = 'SPACE_BETWEEN';
  header.counterAxisAlignItems = 'CENTER';

  const identity = auto('Membership result identity', 'HORIZONTAL', { gap: mobile ? 8 : 12 });
  identity.counterAxisAlignItems = 'CENTER';
  const statusIcon = auto('Joined project status', 'HORIZONTAL', { fill: 'flow/active-soft', radius: 'radius/full' });
  fixed(statusIcon, mobile ? 42 : 44, mobile ? 42 : 44);
  statusIcon.primaryAxisAlignItems = 'CENTER';
  statusIcon.counterAxisAlignItems = 'CENTER';
  statusIcon.appendChild(icon(
    'Members icon',
    '<circle cx="7" cy="5" r="3" stroke="currentColor" stroke-width="1.8"/><path d="M1.5 15c.7-3 2.5-4.5 5.5-4.5S11.8 12 12.5 15M13 3.5a3 3 0 0 1 0 5.7M14 11c2 .4 3.2 1.7 3.6 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    20,
    'category/mint',
    '0 0 18 18',
  ));
  const statusBadge = auto('Joined check badge', 'HORIZONTAL', { fill: 'category/mint', radius: 'radius/full' });
  fixed(statusBadge, 18, 18);
  statusBadge.primaryAxisAlignItems = 'CENTER';
  statusBadge.counterAxisAlignItems = 'CENTER';
  statusBadge.appendChild(icon('Joined check', '<path d="m3 8 3.2 3.2L13 4.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>', 12, 'text/on-dark', '0 0 16 16'));
  statusIcon.appendChild(statusBadge);
  statusBadge.layoutPositioning = 'ABSOLUTE';
  statusBadge.x = mobile ? 27 : 29;
  statusBadge.y = mobile ? 27 : 29;
  identity.appendChild(statusIcon);

  const heading = auto('Dialog heading', 'VERTICAL', { gap: 2 });
  heading.appendChild(text('Dialog title', '你已加入專案', 'Heading / H3'));
  heading.appendChild(text('Dialog subtitle', mobile ? '現在可以開始參與協作' : '專案已出現在你的工作區，可以開始協作', 'Body / Small', 'text/secondary'));
  identity.appendChild(heading);
  header.appendChild(identity);

  const close = auto('Close dialog action', 'HORIZONTAL', { fill: 'bg/subtle', radius: 'radius/md' });
  fixed(close, 36, 36);
  close.primaryAxisAlignItems = 'CENTER';
  close.counterAxisAlignItems = 'CENTER';
  close.appendChild(icon('Close icon', '<path d="m7 7 10 10M17 7 7 17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 20, 'text/secondary'));
  header.appendChild(close);
  response.appendChild(header);

  const projectCard = auto('Joined project summary', 'VERTICAL', {
    gap: mobile ? 10 : 8,
    padding: [mobile ? 16 : 18],
    fill: 'bg/subtle',
    stroke: 'flow/active',
    radius: 'radius/lg',
  });
  fixed(projectCard, contentWidth, mobile ? 170 : 142);
  projectCard.primaryAxisAlignItems = 'SPACE_BETWEEN';

  const projectTop = auto('Project and inviter', 'HORIZONTAL', { gap: mobile ? 12 : 16 });
  fixed(projectTop, contentWidth - (mobile ? 32 : 36), mobile ? 76 : 72);
  projectTop.counterAxisAlignItems = 'CENTER';
  const projectVisual = figma.createFrame();
  projectVisual.name = 'Project mark and inviter avatar';
  projectVisual.resize(mobile ? 56 : 60, mobile ? 56 : 60);
  projectVisual.fills = [];
  const projectMark = auto('Project mark', 'HORIZONTAL', { fill: 'action/primary', radius: 'radius/lg' });
  fixed(projectMark, mobile ? 52 : 56, mobile ? 52 : 56);
  projectMark.primaryAxisAlignItems = 'CENTER';
  projectMark.counterAxisAlignItems = 'CENTER';
  projectMark.appendChild(text('Project initial', 'F', 'Heading / H3', 'text/on-dark'));
  projectVisual.appendChild(projectMark);
  projectMark.x = 0;
  projectMark.y = 0;
  const inviterAvatar = auto('Inviter avatar', 'HORIZONTAL', { fill: 'flow/done', radius: 'radius/full' });
  fixed(inviterAvatar, mobile ? 28 : 30, mobile ? 28 : 30);
  inviterAvatar.primaryAxisAlignItems = 'CENTER';
  inviterAvatar.counterAxisAlignItems = 'CENTER';
  inviterAvatar.appendChild(text('Inviter initial', 'M', 'Label / Small', 'text/on-dark'));
  applyStroke(inviterAvatar, 'bg/subtle', 4);
  projectVisual.appendChild(inviterAvatar);
  inviterAvatar.x = mobile ? 38 : 42;
  inviterAvatar.y = mobile ? 38 : 42;
  projectTop.appendChild(projectVisual);

  const projectCopy = auto('Joined project copy', 'VERTICAL', { gap: 2 });
  projectCopy.appendChild(text('Inviter message', 'Mina 已將你加入', 'Body / Small', 'text/secondary'));
  projectCopy.appendChild(text('Project name', 'Flowboard 即時協作', mobile ? 'Label / Medium' : 'Heading / H3'));
  projectCopy.appendChild(text('Workspace name', '無限有限公司', 'Body / Small', 'text/secondary'));
  projectTop.appendChild(projectCopy);
  projectCard.appendChild(projectTop);

  if (mobile) {
    const cardDivider = figma.createRectangle();
    cardDivider.name = 'Project summary divider';
    cardDivider.resize(contentWidth - 32, 1);
    applyFill(cardDivider, 'border/default');
    projectCard.appendChild(cardDivider);
  }

  const badges = auto('Membership badges', 'HORIZONTAL');
  fixed(badges, contentWidth - (mobile ? 32 : 36), mobile ? 26 : 24);
  badges.primaryAxisAlignItems = 'SPACE_BETWEEN';
  badges.counterAxisAlignItems = 'CENTER';
  const joined = auto('Joined badge', 'HORIZONTAL', { gap: 6, padding: [4, 10], fill: 'category/mint-soft', radius: 'radius/full' });
  joined.counterAxisAlignItems = 'CENTER';
  joined.appendChild(icon('Joined badge check', '<path d="m3 8 3.2 3.2L13 4.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>', 12, 'category/mint', '0 0 16 16'));
  joined.appendChild(text('Joined label', '已加入', 'Label / Small', 'category/mint'));
  badges.appendChild(joined);
  const role = auto('Project role badge', 'HORIZONTAL', { padding: [4, 12], fill: 'category/lavender-soft', radius: 'radius/full' });
  role.appendChild(text('Project role', 'EDITOR', 'Label / Small', 'category/lavender'));
  badges.appendChild(role);
  projectCard.appendChild(badges);
  response.appendChild(projectCard);

  const details = auto('Member information', 'VERTICAL', { gap: 6 });
  fixed(details, contentWidth, 138);
  details.appendChild(text('Section title', '成員資訊', 'Label / Small', 'text/secondary'));
  const detailValues: Array<[string, string]> = [
    ['工作區', '無限有限公司'],
    ['專案角色', '編輯者'],
    ['加入時間', mobile ? '9 月 20 日 13:42' : '2026 年 9 月 20 日 13:42'],
  ];
  detailValues.forEach(([label, value], index) => {
    details.appendChild(projectMemberAddedDetailRow(label, value, contentWidth));
    if (index < detailValues.length - 1) {
      const divider = figma.createRectangle();
      divider.name = `Member detail divider ${index + 1}`;
      divider.resize(contentWidth, 1);
      applyFill(divider, 'border/default');
      details.appendChild(divider);
    }
  });
  response.appendChild(details);

  const divider = figma.createRectangle();
  divider.name = 'Action divider';
  divider.resize(contentWidth, 1);
  applyFill(divider, 'border/default');
  response.appendChild(divider);

  const actionHeight = 48;
  const actions = auto('Dialog actions', mobile ? 'VERTICAL' : 'HORIZONTAL', { gap: mobile ? 12 : 12 });
  fixed(actions, contentWidth, mobile ? 108 : actionHeight);
  const closeAction = responseAction('Outline', '關閉', mobile ? contentWidth : 148, actionHeight);
  const projectAction = responseAction('Primary', '前往專案', mobile ? contentWidth : contentWidth - 160, actionHeight);
  if (mobile) {
    actions.appendChild(projectAction);
    actions.appendChild(closeAction);
  } else {
    actions.appendChild(closeAction);
    actions.appendChild(projectAction);
  }
  response.appendChild(actions);

  const availability = text(
    'Project availability note',
    mobile ? '稍後仍可從「無限有限公司」再次開啟' : '你可以隨時從「無限有限公司」再次開啟這個專案',
    'Label / Small',
    'text/tertiary',
  );
  availability.textAlignHorizontal = 'CENTER';
  availability.textAutoResize = 'HEIGHT';
  availability.resize(contentWidth, 16);
  response.appendChild(availability);
  return response;
}

function notificationSkeletonRow(width: number, index: number): FrameNode {
  const row = auto(`Notification skeleton ${index + 1}`, 'HORIZONTAL', { gap: 12, padding: [14], fill: 'bg/subtle', radius: 'radius/lg' });
  fixed(row, width, 76);
  const avatar = figma.createEllipse();
  avatar.name = 'Avatar skeleton';
  avatar.resize(40, 40);
  applyFill(avatar, 'border/default');
  row.appendChild(avatar);
  const lines = auto('Text skeletons', 'VERTICAL', { gap: 8 });
  const first = figma.createRectangle(); first.name = 'Title skeleton'; first.resize(width - 110, 12); first.cornerRadius = 6; applyFill(first, 'border/default');
  const second = figma.createRectangle(); second.name = 'Body skeleton'; second.resize(width - (index === 1 ? 170 : 140), 10); second.cornerRadius = 5; applyFill(second, 'border/strong');
  lines.appendChild(first); lines.appendChild(second); row.appendChild(lines);
  return row;
}

function notificationDropdownVariant(viewport: NotificationViewport, state: NotificationState): ComponentNode {
  const mobile = viewport === 'Mobile';
  const width = mobile ? 358 : 400;
  const contentWidth = width - 32;
  const height = state === 'Default' ? (mobile ? 532 : 510) : 350;
  const menu = figma.createComponent();
  menu.name = `Viewport=${viewport}, State=${state}`;
  menu.description = 'shadcn-vue/DropdownMenuContent + ScrollArea · Notification read model';
  menu.layoutMode = 'VERTICAL';
  menu.itemSpacing = 12;
  fixed(menu, width, height);
  setPadding(menu, 16);
  applyFill(menu, 'bg/surface');
  applyStroke(menu);
  setRadius(menu, 'radius/xl');
  menu.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#29324A'), a: 0.18 }, offset: { x: 0, y: 12 }, radius: 24, spread: 0, visible: true, blendMode: 'NORMAL' }];

  const header = auto('Notification header', 'HORIZONTAL');
  fixed(header, contentWidth, 32);
  header.primaryAxisAlignItems = 'SPACE_BETWEEN';
  header.counterAxisAlignItems = 'CENTER';
  header.appendChild(text('Title', '通知', 'Heading / H3'));
  if (state === 'Default') {
    const headerActions = auto('Notification header actions', 'HORIZONTAL', { gap: 8 });
    headerActions.counterAxisAlignItems = 'CENTER';
    const count = auto('Unread count', 'HORIZONTAL', { padding: [5, 10], fill: 'action/primary-soft', radius: 'radius/full' });
    count.appendChild(text('Count label', '2 則未讀', 'Label / Small', 'category/coral'));
    headerActions.appendChild(count);
    headerActions.appendChild(instance(
      componentVariant('Notification Read Action', `Viewport=${viewport}, Scope=All, State=Default`),
      'Mark all as read action',
    ));
    header.appendChild(headerActions);
  } else {
    header.appendChild(text('State label', state === 'Loading' ? '載入中' : state === 'Empty' ? '0 則未讀' : '暫時無法顯示', 'Body / Small', 'text/secondary'));
  }
  menu.appendChild(header);
  const divider = figma.createRectangle(); divider.name = 'Divider'; divider.resize(contentWidth, 1); applyFill(divider, 'border/default'); menu.appendChild(divider);

  if (state === 'Default') {
    const list = auto('Notification list', 'VERTICAL', { gap: 8 });
    const unread = instance(componentVariant('Notification Item', `Viewport=${viewport}, State=Unread`), 'Unread notification');
    const read = instance(componentVariant('Notification Item', `Viewport=${viewport}, State=Read`), 'Read notification');
    list.appendChild(unread);
    list.appendChild(read);
    menu.appendChild(list);
    menu.appendChild(text('Pagination hint', '目前顯示最近通知', 'Body / Small', 'text/tertiary'));
    return menu;
  }

  if (state === 'Loading') {
    const loading = auto('Loading notifications', 'VERTICAL', { gap: 8 });
    [0, 1, 2].forEach((index) => loading.appendChild(notificationSkeletonRow(contentWidth, index)));
    menu.appendChild(loading);
    return menu;
  }

  const message = auto(`Notification ${state.toLowerCase()} state`, 'VERTICAL', { gap: 10, padding: [28, 20] });
  fixed(message, contentWidth, 244);
  message.primaryAxisAlignItems = 'CENTER';
  message.counterAxisAlignItems = 'CENTER';
  const iconBox = auto('State icon', 'HORIZONTAL', { fill: state === 'Error' ? 'feedback/danger-soft' : 'bg/subtle', radius: 'radius/full' });
  fixed(iconBox, 52, 52);
  iconBox.primaryAxisAlignItems = 'CENTER';
  iconBox.counterAxisAlignItems = 'CENTER';
  iconBox.appendChild(icon(
    state === 'Error' ? 'Error icon' : 'Empty bell icon',
    state === 'Error'
      ? '<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2"/><path d="M12 7v6M12 17h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
      : '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    24,
    state === 'Error' ? 'feedback/danger' : 'text/secondary',
  ));
  message.appendChild(iconBox);
  message.appendChild(text('State title', state === 'Error' ? '通知載入失敗' : '還沒有通知', 'Heading / H3'));
  message.appendChild(text('State description', state === 'Error' ? '請稍後再試一次。' : '有新的工作區邀請時會顯示在這裡。', 'Body / Small', 'text/secondary'));
  if (state === 'Error') {
    const retry = instance(componentVariant('Button', 'Primary'), 'Retry button');
    overrideText(retry, 'Label', '重新載入');
    message.appendChild(retry);
  }
  menu.appendChild(message);
  return menu;
}

function selectComponent(): ComponentNode {
  const select = figma.createComponent();
  select.name = 'Select';
  select.description = 'Horizontal Auto Layout · fixed width 320px · selected value with chevron';
  select.layoutMode = 'HORIZONTAL'; select.primaryAxisAlignItems = 'SPACE_BETWEEN';
  fixed(select, 320, 52); setPadding(select, 14, 16); applyFill(select, 'bg/surface'); applyStroke(select); setRadius(select, 'radius/md');
  select.appendChild(text('Value', '後端', 'Body / Medium'));
  select.appendChild(text('Chevron', '⌄', 'Heading / H3', 'text/secondary'));
  return select;
}

function colorSwatchVariant(colorName: typeof categoryColorKeys[number]): ComponentNode {
  const swatch = figma.createComponent();
  swatch.name = `Color=${colorName}, Selected=${colorName === 'mint' ? 'True' : 'False'}`;
  swatch.description = '44×44 touch target · Category color';
  fixed(swatch, 44, 44); applyFill(swatch, `category/${colorName}-soft`); setRadius(swatch, 'radius/md');
  const dot = figma.createEllipse(); dot.name = 'Color dot'; dot.resize(26, 26); dot.x = 9; dot.y = 9; applyFill(dot, `category/${colorName}`); swatch.appendChild(dot);
  if (colorName === 'mint') swatch.appendChild(text('Selected', '✓', 'Label / Medium', 'text/on-dark'));
  return swatch;
}

function emptyStateComponent(): ComponentNode {
  const state = figma.createComponent(); state.name = 'Empty State'; state.description = 'Vertical Auto Layout · empty board column';
  state.layoutMode = 'VERTICAL'; state.primaryAxisAlignItems = 'CENTER'; state.counterAxisAlignItems = 'CENTER'; state.itemSpacing = 12;
  fixed(state, 280, 220); setPadding(state, 24); applyFill(state, 'bg/subtle'); applyStroke(state); setRadius(state, 'radius/lg');
  state.appendChild(text('Icon', '＋', 'Heading / H1', 'text/secondary'));
  state.appendChild(text('Title', '這個欄位還沒有卡片', 'Label / Medium'));
  state.appendChild(text('Description', '新增卡片開始整理下一步。', 'Body / Small', 'text/secondary'));
  return state;
}

function componentSet(name: string, variants: ComponentNode[], parent: FrameNode): ComponentSetNode {
  const columns = variants.length >= 12 ? 4 : variants.length >= 6 ? 3 : Math.max(variants.length, 1);
  const columnWidth = Math.max(...variants.map((variant) => variant.width)) + 24;
  const rowHeight = Math.max(...variants.map((variant) => variant.height)) + 24;
  variants.forEach((variant, index) => {
    variant.x = (index % columns) * columnWidth;
    variant.y = Math.floor(index / columns) * rowHeight;
  });
  const set = figma.combineAsVariants(variants, parent);
  set.name = name;
  set.description = `Flowboard reusable ${name} variants`;
  tag(set, 'component-set');
  return set;
}

async function buildComponents(replace = true): Promise<FrameNode> {
  if (!replace) {
    const existing = await existingGeneratedRoot('02 · Components', 'Flowboard Components');
    if (existing) return existing;
  }
  const root = await preparePage('02 · Components', 'Flowboard Components');
  root.layoutMode = 'VERTICAL';
  root.itemSpacing = 48;
  root.paddingTop = root.paddingRight = root.paddingBottom = root.paddingLeft = 40;
  applyFill(root, 'bg/auth');
  root.appendChild(text('Title', 'Flowboard Components', 'Heading / H1'));
  root.appendChild(text('Description', '每個可重複使用的 Pattern 都有一個 main component 或 component set；Screens 僅使用 Instances。', 'Body / Large', 'text/secondary'));

  const buttonRow = auto('Button', 'HORIZONTAL', { gap: 24 });
  root.appendChild(buttonRow);
  componentSets.Button = componentSet('Button', ['Primary', 'Secondary', 'Outline', 'Ghost', 'Danger'].map(buttonVariant), buttonRow);
  createEmailVerificationComponents(root);
  createAvatarSettingsComponents(root);
  createBoardPhaseAComponents(root);
  createBoardPhaseAPlusComponents(root);
  createAddColumnComponents(root);
  createManagementComponents(root);

  const inputRow = auto('Input', 'HORIZONTAL', { gap: 24 });
  root.appendChild(inputRow);
  componentSets.Input = componentSet('Input', ['Default', 'Focused', 'Filled', 'Error'].map(inputVariant), inputRow);
  createPasswordRecoveryComponents(root);

  const avatarRow = auto('Avatar', 'HORIZONTAL', { gap: 24 });
  root.appendChild(avatarRow);
  componentSets.Avatar = componentSet('Avatar', [24, 32, 40].map(avatarVariant), avatarRow);

  const projectMemberCandidateRow = auto('Project Member Candidate', 'HORIZONTAL', { gap: 24 });
  root.appendChild(projectMemberCandidateRow);
  componentSets['Project Member Candidate'] = componentSet(
    'Project Member Candidate',
    (['Desktop', 'Mobile'] as const).flatMap((viewport) =>
      (['Available', 'Selected', 'Joined'] as const).map((state) => projectMemberCandidateVariant(viewport, state)),
    ),
    projectMemberCandidateRow,
  );

  const projectRoleOptionRow = auto('Project Role Option', 'HORIZONTAL', { gap: 24 });
  root.appendChild(projectRoleOptionRow);
  componentSets['Project Role Option'] = componentSet(
    'Project Role Option',
    (['Desktop', 'Mobile'] as const).flatMap((viewport) =>
      (['EDITOR', 'VIEWER'] as const).flatMap((role) =>
        [true, false].map((selected) => projectRoleOptionVariant(viewport, role, selected)),
      ),
    ),
    projectRoleOptionRow,
  );

  const projectAddMemberDialogRow = auto('Project Add Member Dialog', 'HORIZONTAL', { gap: 24 });
  root.appendChild(projectAddMemberDialogRow);
  componentSets['Project Add Member Dialog'] = componentSet(
    'Project Add Member Dialog',
    (['Desktop', 'Mobile'] as const).flatMap((viewport) =>
      (['Default', 'Loading', 'Empty', 'Error', 'Processing'] as const).map((state) => projectAddMemberDialogVariant(viewport, state)),
    ),
    projectAddMemberDialogRow,
  );

  const notificationTriggerRow = auto('Notification Trigger', 'HORIZONTAL', { gap: 24 });
  root.appendChild(notificationTriggerRow);
  componentSets['Notification Trigger'] = componentSet(
    'Notification Trigger',
    (['Default', 'Unread', 'Open'] as const).map(notificationTriggerVariant),
    notificationTriggerRow,
  );

  const notificationReadActionRow = auto('Notification Read Action', 'HORIZONTAL', { gap: 24 });
  root.appendChild(notificationReadActionRow);
  componentSets['Notification Read Action'] = componentSet(
    'Notification Read Action',
    (['Desktop', 'Mobile'] as const).flatMap((viewport) =>
      (['Single', 'All'] as const).flatMap((scope) =>
        (['Default', 'Processing', 'Complete', 'Error'] as const).map((state) =>
          notificationReadActionVariant(viewport, scope, state),
        ),
      ),
    ),
    notificationReadActionRow,
  );

  const notificationItemRow = auto('Notification Item', 'HORIZONTAL', { gap: 24 });
  root.appendChild(notificationItemRow);
  componentSets['Notification Item'] = componentSet(
    'Notification Item',
    (['Desktop', 'Mobile'] as const).flatMap((viewport) =>
      (['Unread', 'Read'] as const).map((state) => notificationItemVariant(viewport, state)),
    ),
    notificationItemRow,
  );

  const invitationDetailRow = auto('Workspace Invitation Detail Dialog', 'HORIZONTAL', { gap: 24 });
  root.appendChild(invitationDetailRow);
  componentSets['Workspace Invitation Detail Dialog'] = componentSet(
    'Workspace Invitation Detail Dialog',
    (['Desktop', 'Mobile'] as const).flatMap((viewport) =>
      (['Loading', 'Pending', 'Responding', 'Accepted', 'Declined', 'Unavailable'] as const).map((state) =>
        workspaceInvitationDetailDialogVariant(viewport, state),
      ),
    ),
    invitationDetailRow,
  );

  const projectMemberAddedDetailRow = auto('Project Member Added Notification Detail Dialog', 'HORIZONTAL', { gap: 24 });
  root.appendChild(projectMemberAddedDetailRow);
  componentSets['Project Member Added Notification Detail Dialog'] = componentSet(
    'Project Member Added Notification Detail Dialog',
    (['Desktop', 'Mobile'] as const).map((viewport) =>
      projectMemberAddedNotificationDetailVariant(viewport),
    ),
    projectMemberAddedDetailRow,
  );

  const notificationDropdownRow = auto('Notification Dropdown', 'HORIZONTAL', { gap: 24 });
  root.appendChild(notificationDropdownRow);
  componentSets['Notification Dropdown'] = componentSet(
    'Notification Dropdown',
    (['Desktop', 'Mobile'] as const).flatMap((viewport) =>
      (['Default', 'Loading', 'Empty', 'Error'] as const).map((state) => notificationDropdownVariant(viewport, state)),
    ),
    notificationDropdownRow,
  );

  const badgeRow = auto('Badge', 'HORIZONTAL', { gap: 24 });
  root.appendChild(badgeRow);
  componentSets.Badge = componentSet('Badge', [['API', 'category/coral'], ['Session', 'category/mint'], ['Review', 'category/amber'], ['Done', 'category/lavender']].map(([label, color]) => badgeVariant(label, color)), badgeRow);

  const fieldRow = auto('Form controls', 'HORIZONTAL', { gap: 24 });
  root.appendChild(fieldRow);
  const select = selectComponent(); tag(select, 'component'); standaloneComponents[select.name] = select; fieldRow.appendChild(select);
  componentSets['Category Color'] = componentSet('Category Color', categoryColorKeys.map(colorSwatchVariant), fieldRow);

  const taskCardRow = auto('Task Card', 'HORIZONTAL', { gap: 24 });
  root.appendChild(taskCardRow);
  componentSets['Task Card'] = componentSet('Task Card', (['Default', 'Progress', 'Locked', 'Done'] as const).map(taskCardVariant), taskCardRow);

  const projectCardRow = auto('Project Card', 'HORIZONTAL', { gap: 24 });
  root.appendChild(projectCardRow);
  componentSets['Project Card'] = componentSet(
    'Project Card',
    (['Desktop', 'Tablet', 'Mobile'] as const).flatMap((viewport) => {
      const states: readonly ProjectCardState[] = viewport === 'Desktop'
        ? ['Default', 'Selected']
        : ['Default', 'Expanded'];
      return states.flatMap((state) =>
        (['Active', 'OnHold', 'Completed'] as const).map((status) => projectOverviewCardVariant(viewport, state, status)),
      );
    }),
    projectCardRow,
  );

  const core = auto('Core components', 'HORIZONTAL', { gap: 48 });
  root.appendChild(core);
  [
    boardColumnComponent(),
    selectedProjectMembersComponent(),
    dialogComponent(),
    workspaceInviteDialogComponent(),
    workspaceInviteDialogComponent(true),
    emptyStateComponent(),
  ].forEach((component) => {
    tag(component, 'component');
    standaloneComponents[component.name] = component;
    core.appendChild(component);
  });
  return root;
}

function componentVariant(setName: string, includes = ''): ComponentNode | undefined {
  const set = componentSets[setName];
  return set?.children.find((child) => child.type === 'COMPONENT' && child.name.includes(includes)) as ComponentNode | undefined;
}

function localComponent(name: string): ComponentNode | undefined {
  return standaloneComponents[name];
}

async function hydrateComponentCache(): Promise<void> {
  if (componentSets.Button && componentSets['Task Card'] && componentSets['Project Card'] && componentSets['Project Member Candidate'] && componentSets['Project Role Option'] && componentSets['Project Add Member Dialog'] && componentSets['Notification Read Action'] && componentSets['Notification Dropdown'] && componentSets['Workspace Invitation Detail Dialog'] && componentSets['Project Member Added Notification Detail Dialog'] && standaloneComponents['Selected Project Members']) return;
  const page = figma.root.children.find((candidate) => candidate.name === '02 · Components');
  if (!page) return;
  await figma.setCurrentPageAsync(page);
  page.findAllWithCriteria({ types: ['COMPONENT_SET'] }).forEach((set) => {
    componentSets[set.name] = set;
  });
  page.findAllWithCriteria({ types: ['COMPONENT'] }).forEach((component) => {
    if (!component.parent || component.parent.type !== 'COMPONENT_SET') standaloneComponents[component.name] = component;
  });
}

function instance(component: ComponentNode | undefined, fallbackName: string): InstanceNode | FrameNode {
  if (component) return component.createInstance();
  const fallback = auto(fallbackName, 'VERTICAL', { padding: [16], fill: 'bg/surface', radius: 'radius/lg' });
  fallback.appendChild(text('Fallback', fallbackName, 'Body / Small'));
  return fallback;
}

function overrideText(node: SceneNode, layerName: string, value: string): void {
  const target = (node as any).findOne((child: SceneNode) => child.type === 'TEXT' && child.name === layerName) as TextNode | null;
  if (target) target.characters = value;
}

function appHeader(): FrameNode {
  const header = auto('Header', 'HORIZONTAL', { gap: 24, padding: [12, 32], fill: 'bg/dark' });
  fixed(header, 1440, 56);
  header.primaryAxisAlignItems = 'SPACE_BETWEEN';
  const brand = auto('Brand', 'HORIZONTAL', { gap: 12 });
  const mark = auto('Logo mark', 'HORIZONTAL', { gap: 6 });
  const coral = figma.createRectangle(); coral.resize(18, 24); coral.cornerRadius = 4; applyFill(coral, 'action/primary');
  const mint = figma.createRectangle(); mint.resize(18, 16); mint.cornerRadius = 4; applyFill(mint, 'flow/active');
  mark.appendChild(coral); mark.appendChild(mint);
  brand.appendChild(mark); brand.appendChild(text('Wordmark', 'Flowboard', 'Heading / H3', 'text/on-dark'));
  const nav = auto('Navigation', 'HORIZONTAL', { gap: 24 });
  nav.appendChild(text('Workspace', '工作區', 'Body / Medium', 'text/on-dark'));
  nav.appendChild(text('Recent', '最近', 'Body / Medium', 'text/on-dark'));
  const actions = auto('Header actions', 'HORIZONTAL', { gap: 16 });
  const plus = auto('Create button', 'HORIZONTAL', { padding: [8, 12], fill: 'action/primary', radius: 'radius/md' });
  plus.appendChild(text('Icon', '+', 'Heading / H3', 'text/on-dark'));
  const notification = instance(componentVariant('Notification Trigger', 'State=Unread'), 'Notification trigger');
  const avatar = instance(componentVariant('Avatar', 'Size=32'), 'Avatar');
  actions.appendChild(plus); actions.appendChild(notification); actions.appendChild(avatar);
  header.appendChild(brand); header.appendChild(nav); header.appendChild(actions);
  return header;
}

function workspaceOverviewSidebar(): FrameNode {
  const sidebar = auto('Workspace overview sidebar', 'VERTICAL', { padding: [32, 16, 24, 16], fill: 'bg/canvas' });
  fixed(sidebar, 256, 844);
  sidebar.primaryAxisAlignItems = 'SPACE_BETWEEN';

  const upper = auto('Workspace navigation', 'VERTICAL', { gap: 16 });
  fixed(upper, 224, 420);
  upper.appendChild(text('Workspace label', '你的工作區', 'Label / Small', 'text/secondary'));
  const workspace = auto('Selected workspace', 'HORIZONTAL', { gap: 12, padding: [10, 12], fill: 'bg/dark', radius: 'radius/lg' });
  fixed(workspace, 224, 56);
  workspace.counterAxisAlignItems = 'CENTER';
  const logo = auto('Workspace avatar', 'HORIZONTAL', { fill: 'action/primary', radius: 'radius/md' });
  fixed(logo, 40, 40);
  logo.primaryAxisAlignItems = 'CENTER';
  logo.counterAxisAlignItems = 'CENTER';
  logo.appendChild(text('Initial', 'J', 'Label / Medium', 'text/on-dark'));
  const labels = auto('Workspace labels', 'VERTICAL', { gap: 2 });
  labels.appendChild(text('Workspace name', 'Jeffery 的工作區', 'Label / Medium', 'text/on-dark'));
  labels.appendChild(text('Workspace meta', '擁有者 · 3 個專案', 'Body / Small', 'text/on-dark-muted'));
  workspace.appendChild(logo);
  workspace.appendChild(labels);
  upper.appendChild(workspace);

  const createWorkspace = auto('Create workspace', 'HORIZONTAL', { gap: 12, padding: [10, 12], fill: 'bg/surface', stroke: 'border/default', radius: 'radius/md' });
  fixed(createWorkspace, 224, 44);
  createWorkspace.counterAxisAlignItems = 'CENTER';
  createWorkspace.appendChild(icon('Plus icon', '<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 18));
  createWorkspace.appendChild(text('Label', '新增工作區', 'Body / Medium'));
  upper.appendChild(createWorkspace);

  const divider = figma.createRectangle();
  divider.name = 'Sidebar divider';
  divider.resize(224, 1);
  applyFill(divider, 'border/strong');
  upper.appendChild(divider);
  upper.appendChild(text('Management label', '工作區管理', 'Label / Small', 'text/secondary'));
  const management = auto('Management links', 'VERTICAL', { gap: 4 });
  const rows: Array<[string, string, string]> = [
    ['Members', '成員', '5'],
    ['Archive', '已封存專案', '1'],
  ];
  rows.forEach(([name, label, count]) => {
    const row = auto(`Management / ${name}`, 'HORIZONTAL', { gap: 12, padding: [9, 4] });
    fixed(row, 224, 36);
    row.counterAxisAlignItems = 'CENTER';
    row.appendChild(icon(`${name} icon`, name === 'Members'
      ? '<circle cx="9" cy="8" r="3" stroke="currentColor" stroke-width="2"/><path d="M3 20c0-4 2.5-6 6-6s6 2 6 6M17 7c2 0 4 1.5 4 4M17 14c2.5 0 4 2 4 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
      : '<path d="M3 6h18v14H3zM2 3h20v4H2zM9 12h6" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>', 18));
    const labelNode = text('Label', label, 'Body / Medium');
    labelNode.resize(164, 22);
    row.appendChild(labelNode);
    row.appendChild(text('Count', count, 'Body / Small', 'text/secondary'));
    management.appendChild(row);
  });
  upper.appendChild(management);
  sidebar.appendChild(upper);

  const members = auto('Workspace members', 'VERTICAL', { gap: 12 });
  members.appendChild(text('Members label', '工作區成員', 'Label / Small', 'text/secondary'));
  members.appendChild(projectMemberRail(['J', 'M', 'A', '+2'], 32));
  members.appendChild(text('Members hint', '5 位成員正在一起推進工作', 'Body / Small', 'text/secondary'));
  sidebar.appendChild(members);
  return sidebar;
}

function workspaceProjectCard(
  layout: WorkspaceProjectLayout,
  preview: WorkspaceProjectPreview,
  titleValue: string,
  description: string,
  meta: string,
): InstanceNode | FrameNode {
  const card = instance(componentVariant('Workspace Project Preview', `Layout=${layout}, Preview=${preview}`), 'Workspace Project Preview');
  overrideText(card, 'Title', titleValue);
  overrideText(card, 'Description', description);
  overrideText(card, 'Meta', meta);
  return card;
}

function workspacePrimaryAction(width: number): InstanceNode | FrameNode {
  const action = instance(componentVariant('Button', 'Primary'), 'Create project');
  fixed(action, width, 48);
  overrideText(action, 'Label', '新增專案');
  return action;
}

function workspaceSelector(width: number): FrameNode {
  const selector = auto('Current workspace switcher', 'HORIZONTAL', { gap: 12, padding: [10, 12], fill: 'bg/subtle', stroke: 'border/default', radius: 'radius/lg' });
  fixed(selector, width, 56);
  selector.counterAxisAlignItems = 'CENTER';
  const avatar = auto('Workspace avatar', 'HORIZONTAL', { fill: 'action/primary', radius: 'radius/md' });
  fixed(avatar, 32, 32);
  avatar.primaryAxisAlignItems = 'CENTER';
  avatar.counterAxisAlignItems = 'CENTER';
  avatar.appendChild(text('Initial', 'J', 'Label / Medium', 'text/on-dark'));
  selector.appendChild(avatar);
  const copy = auto('Workspace copy', 'VERTICAL', { gap: 2 });
  const copyWidth = width - 100;
  fixed(copy, copyWidth, 38);
  copy.appendChild(text('Workspace name', 'Jeffery 的工作區', 'Label / Medium'));
  copy.appendChild(text('Workspace meta', '3 個專案 · 5 位成員', 'Body / Small', 'text/secondary'));
  selector.appendChild(copy);
  selector.appendChild(icon('Chevron down', '<path d="m6 9 6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', 20));
  return selector;
}

function workspaceCompactHeader(width: 768 | 390): FrameNode {
  const mobile = width === 390;
  const header = auto('Workspace header', 'HORIZONTAL', { padding: [12, mobile ? 20 : 24], fill: 'bg/dark' });
  fixed(header, width, 64);
  header.primaryAxisAlignItems = 'SPACE_BETWEEN';
  header.counterAxisAlignItems = 'CENTER';
  const brand = auto('Brand', 'HORIZONTAL', { gap: 12 });
  brand.counterAxisAlignItems = 'CENTER';
  if (mobile) {
    const menu = auto('Menu button', 'HORIZONTAL', { fill: 'bg/dark-raised', radius: 'radius/md' });
    fixed(menu, 40, 40);
    menu.primaryAxisAlignItems = 'CENTER';
    menu.counterAxisAlignItems = 'CENTER';
    menu.appendChild(icon('Menu icon', '<path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 20, 'text/on-dark'));
    brand.appendChild(menu);
  }
  const mark = auto('Logo mark', 'HORIZONTAL', { gap: 6 });
  const coral = figma.createRectangle(); coral.resize(18, 24); coral.cornerRadius = 4; applyFill(coral, 'action/primary');
  const mint = figma.createRectangle(); mint.resize(18, 16); mint.cornerRadius = 4; applyFill(mint, 'flow/active');
  mark.appendChild(coral); mark.appendChild(mint); brand.appendChild(mark);
  brand.appendChild(text('Wordmark', 'Flowboard', mobile ? 'Heading / H2' : 'Heading / H3', 'text/on-dark'));
  const actions = auto('Header actions', 'HORIZONTAL', { gap: 16 });
  actions.counterAxisAlignItems = 'CENTER';
  const plus = auto('Create project shortcut', 'HORIZONTAL', { fill: 'bg/dark-raised', radius: 'radius/md' });
  fixed(plus, 40, 40);
  plus.primaryAxisAlignItems = 'CENTER';
  plus.counterAxisAlignItems = 'CENTER';
  plus.appendChild(icon('Plus icon', '<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 22, 'text/on-dark'));
  actions.appendChild(plus);
  actions.appendChild(instance(componentVariant('Avatar', 'Size=32'), 'Avatar'));
  header.appendChild(brand);
  header.appendChild(actions);
  return header;
}

function workspaceCreateProjectTile(): FrameNode {
  const tile = auto('Create new project', 'VERTICAL', { gap: 10, fill: 'bg/canvas', stroke: 'text/tertiary', radius: 'radius/lg' });
  fixed(tile, 352, 180);
  tile.primaryAxisAlignItems = 'CENTER';
  tile.counterAxisAlignItems = 'CENTER';
  tile.dashPattern = [8, 8];
  const plus = auto('Create icon', 'HORIZONTAL', { fill: 'bg/subtle', radius: 'radius-full' });
  fixed(plus, 48, 48);
  plus.primaryAxisAlignItems = 'CENTER';
  plus.counterAxisAlignItems = 'CENTER';
  plus.appendChild(icon('Plus icon', '<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 20));
  tile.appendChild(plus);
  tile.appendChild(text('Title', '建立新的專案', 'Label / Medium'));
  tile.appendChild(text('Description', '從主要看板與四個預設欄位開始', 'Body / Small', 'text/secondary'));
  return tile;
}

function workspaceScreen(): FrameNode {
  const screen = auto('Workspace / Desktop / 1440×900', 'VERTICAL', { fill: 'bg/canvas' });
  fixed(screen, 1440, 900);
  setRadius(screen, 'radius/xl');
  screen.appendChild(appHeader());
  const shell = auto('App shell', 'HORIZONTAL');
  fixed(shell, 1440, 844);
  shell.appendChild(workspaceOverviewSidebar());
  const main = auto('Main content', 'VERTICAL', { gap: 24, padding: [40, 32], fill: 'bg/canvas' });
  fixed(main, 1184, 844);
  const pageHeader = auto('Page header', 'HORIZONTAL');
  pageHeader.primaryAxisAlignItems = 'SPACE_BETWEEN';
  fixed(pageHeader, 1120, 84);
  const heading = auto('Heading', 'VERTICAL', { gap: 8 });
  heading.appendChild(text('Eyebrow', '工作區', 'Label / Small', 'text/secondary'));
  heading.appendChild(text('Title', 'Jeffery 的工作區', 'Heading / H1'));
  heading.appendChild(text('Description', '集中查看所有專案，選一個進入主要看板。', 'Body / Medium', 'text/secondary'));
  pageHeader.appendChild(heading);
  pageHeader.appendChild(workspacePrimaryAction(200));
  main.appendChild(pageHeader);
  const recentSection = auto('Recent section', 'VERTICAL', { gap: 12 });
  const recentHeading = auto('Recent heading', 'HORIZONTAL');
  fixed(recentHeading, 1120, 28);
  recentHeading.primaryAxisAlignItems = 'SPACE_BETWEEN';
  recentHeading.appendChild(text('Section title', '最近開啟', 'Heading / H3'));
  recentHeading.appendChild(text('View all', '查看全部', 'Body / Small', 'action/primary-hover'));
  recentSection.appendChild(recentHeading);
  const recent = auto('Recent projects', 'HORIZONTAL', { gap: 16 });
  recent.appendChild(workspaceProjectCard('DesktopRecent', 'Columns', 'Flowboard 即時協作', '主要看板 · WebSocket 練習', '9 張卡片 · 剛剛開啟'));
  recent.appendChild(workspaceProjectCard('DesktopRecent', 'Timeline', '發佈自動化', '主要看板 · CI/CD 與部署檢查', '14 張卡片 · 昨天開啟'));
  recentSection.appendChild(recent);
  main.appendChild(recentSection);

  const allSection = auto('All projects section', 'VERTICAL', { gap: 12 });
  const allHeading = auto('All projects heading', 'VERTICAL', { gap: 2 });
  allHeading.appendChild(text('Section title', '所有專案', 'Heading / H3'));
  allHeading.appendChild(text('Section meta', '3 個專案 · 依最近更新排序', 'Body / Small', 'text/secondary'));
  allSection.appendChild(allHeading);
  const projects = auto('Project grid', 'HORIZONTAL', { gap: 16 });
  projects.appendChild(workspaceProjectCard('DesktopGrid', 'Columns', 'Flowboard 即時協作', '主要看板 · WebSocket 練習', '更新於 5 分鐘前'));
  projects.appendChild(workspaceProjectCard('DesktopGrid', 'Timeline', '發佈自動化', '主要看板 · CI/CD 與部署檢查', '更新於昨天'));
  projects.appendChild(workspaceProjectCard('DesktopGrid', 'Progress', '技術成長計畫', '主要看板 · .NET、AWS、系統設計', '更新於 8 月 18 日'));
  allSection.appendChild(projects);
  allSection.appendChild(text('Archived projects', '已封存 1 個專案　›', 'Body / Small', 'text/secondary'));
  main.appendChild(allSection);
  shell.appendChild(main);
  screen.appendChild(shell);
  return screen;
}

function taskCard(titleValue: string, meta: string, badge?: string, state: 'Default' | 'Progress' | 'Locked' | 'Done' = 'Default'): InstanceNode | FrameNode {
  const card = instance(componentVariant('Task Card', `State=${state}`), 'Task Card');
  overrideText(card, 'Title', titleValue);
  overrideText(card, 'Metadata', meta);
  if (badge) overrideText(card, 'Badge label', badge);
  return card;
}

function boardColumn(name: string, count: string, colorName: string, cards: Array<[string, string, string?]>): FrameNode {
  const column = auto(`Column / ${name}`, 'VERTICAL', { gap: 12, padding: [16], fill: 'bg/subtle', radius: 'radius/lg' });
  fixed(column, 280, 680);
  applyStroke(column);
  const header = auto('Column header', 'HORIZONTAL', { gap: 12 });
  header.resize(248, 28);
  header.primaryAxisAlignItems = 'SPACE_BETWEEN';
  const accent = figma.createRectangle(); accent.name = 'Status accent'; accent.resize(4, 28); accent.cornerRadius = 2; applyFill(accent, colorName);
  header.appendChild(accent);
  const copy = auto('Column title', 'HORIZONTAL', { gap: 8 }); copy.appendChild(text('Title', name, 'Label / Medium')); copy.appendChild(text('Count', count, 'Body / Small', 'text/secondary'));
  header.appendChild(copy); header.appendChild(dragHandle(40));
  column.appendChild(header);
  cards.forEach(([titleValue, meta, badge]) => column.appendChild(taskCard(titleValue, meta, badge)));
  const add = auto('Add card', 'HORIZONTAL', { gap: 8, padding: [8] });
  add.appendChild(text('Icon', '+', 'Heading / H3', 'text/secondary'));
  add.appendChild(text('Label', '新增卡片', 'Body / Medium', 'text/secondary'));
  column.appendChild(add);
  return column;
}

function boardScreen(): FrameNode {
  const screen = auto('Board / Desktop / 1440×900', 'VERTICAL', { gap: 0, fill: 'bg/canvas' });
  fixed(screen, 1440, 900);
  setRadius(screen, 'radius/xl');
  screen.appendChild(appHeader());
  const content = auto('Main content', 'VERTICAL', { gap: 28, padding: [32], fill: 'bg/canvas' });
  fixed(content, 1440, 844);
  const heading = auto('Page header', 'HORIZONTAL');
  heading.primaryAxisAlignItems = 'SPACE_BETWEEN';
  heading.resize(1376, 72);
  const copy = auto('Board name', 'VERTICAL', { gap: 6 });
  copy.appendChild(text('Breadcrumb', 'Jeffery 的工作區 / Flowboard 即時協作 / 主要看板', 'Label / Small', 'text/secondary'));
  copy.appendChild(text('Title', '產品開發看板', 'Heading / H2'));
  copy.appendChild(text('Subtitle', '專案主要看板 · 即時同步中', 'Body / Small', 'text/secondary'));
  heading.appendChild(copy);
  const avatars = auto('Collaborators', 'HORIZONTAL', { gap: 4 });
  [32, 32, 32].forEach(() => avatars.appendChild(instance(componentVariant('Avatar', 'Size=32'), 'Avatar')));
  const memberActions = auto('Project members', 'HORIZONTAL', { gap: 16 }); memberActions.appendChild(avatars);
  const membersButton = auto('Project members button', 'HORIZONTAL', { gap: 8, padding: [12, 20], fill: 'bg/dark', radius: 'radius/md' }); membersButton.appendChild(icon('Users icon', '<circle cx="8" cy="8" r="3" stroke="currentColor" stroke-width="2"/><path d="M2 20c0-3.5 2.5-6 6-6s6 2.5 6 6M16 5c3 0 5 2 5 5M16 14c3 0 5 2 5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 16, 'text/on-dark')); membersButton.appendChild(text('Label', '專案成員', 'Label / Medium', 'text/on-dark')); memberActions.appendChild(membersButton);
  heading.appendChild(memberActions);
  content.appendChild(heading);
  const columns = auto('Kanban columns', 'HORIZONTAL', { gap: 16 });
  const ready = boardColumn('準備開始', '03', 'flow/ready', []); ready.appendChild(taskCard('建立使用者註冊 API', 'Auth · Backend', 'API')); ready.appendChild(taskCard('登入頁表單驗證', 'Frontend')); ready.appendChild(taskCard('整理 Socket.IO 事件命名', '文件 · 8 月 16 日')); columns.appendChild(ready);
  const active = boardColumn('正在進行', '02', 'flow/active', []); active.appendChild(taskCard('Session Cookie 驗證流程', 'Redis · Auth', 'Session', 'Progress')); active.appendChild(taskCard('Socket handshake middleware', '今天到期')); columns.appendChild(active);
  const review = boardColumn('等待檢視', '02', 'flow/review', []); review.appendChild(taskCard('AuthService 錯誤處理', '等待 review')); review.appendChild(taskCard('更新 session 文件', '2 則留言', undefined, 'Locked')); columns.appendChild(review);
  const done = boardColumn('已完成', '02', 'flow/done', []); done.appendChild(taskCard('建立 Redis 連線模組', '完成於今天', undefined, 'Done')); columns.appendChild(done);
  const addColumn = auto('Add column', 'HORIZONTAL', { gap: 8, padding: [14, 20], fill: 'bg/subtle', radius: 'radius/md' }); fixed(addColumn, 192, 48); applyStroke(addColumn, 'border/strong'); addColumn.appendChild(text('Icon', '+', 'Heading / H3', 'text/secondary')); addColumn.appendChild(text('Label', '新增欄位', 'Label / Medium')); columns.appendChild(addColumn);
  content.appendChild(columns);
  screen.appendChild(content);
  return screen;
}

type EmailBrandState = 'Pending' | 'Loading' | 'Success';
type EmailNoticeState = 'Ready' | 'Cooldown';
type EmailResultState = 'Loading' | 'Success';

function emailSpacer(height: number): FrameNode {
  const spacer = auto(`Space / ${height}`, 'VERTICAL');
  fixed(spacer, 1, height);
  return spacer;
}

function emailBrandVariant(state: EmailBrandState): ComponentNode {
  const panel = figma.createComponent();
  panel.name = `State=${state}`;
  panel.description = 'account/EmailVerificationBrand · Desktop brand panel · native Auto Layout';
  panel.layoutMode = 'VERTICAL';
  panel.primaryAxisSizingMode = 'FIXED';
  panel.counterAxisSizingMode = 'FIXED';
  fixed(panel, 506, 900);
  setPadding(panel, 64, 70, 54, 72);
  applyFill(panel, 'bg/dark');

  const logo = auto('Flowboard logo', 'HORIZONTAL', { gap: 14 });
  logo.counterAxisAlignItems = 'CENTER';
  const mark = auto('Logo mark', 'HORIZONTAL', { gap: 6 });
  mark.counterAxisAlignItems = 'CENTER';
  const coral = figma.createRectangle(); coral.name = 'Coral mark'; coral.resize(18, 25); setRadius(coral, 'radius/sm'); applyFill(coral, 'action/primary');
  const mint = figma.createRectangle(); mint.name = 'Mint mark'; mint.resize(18, 17); setRadius(mint, 'radius/sm'); applyFill(mint, 'flow/active');
  mark.appendChild(coral); mark.appendChild(mint);
  logo.appendChild(mark);
  logo.appendChild(text('Wordmark', 'Flowboard', 'Heading / H2', 'text/on-dark'));
  panel.appendChild(logo);

  panel.appendChild(emailSpacer(130));
  const hero = auto('Brand message', 'VERTICAL', { gap: 20 });
  hero.appendChild(text('Headline', '每段協作，\n都有個起點。', 'Heading / Auth Hero', 'text/on-dark'));
  hero.appendChild(text('Description', state === 'Success'
    ? '信箱已確認，接下來就能與團隊一起推進工作。'
    : state === 'Loading'
      ? '正在確認信箱，稍後就能繼續下一步。'
      : '先確認信箱，再開始與團隊一起推進工作。', 'Body / Medium', 'text/on-dark-muted'));
  panel.appendChild(hero);
  panel.appendChild(emailSpacer(115));

  const board = auto('Verification task preview', 'VERTICAL', { gap: 12, padding: [24], fill: 'bg/auth-card', radius: 'radius/lg' });
  fixed(board, 364, 206);
  board.appendChild(text('Context', 'FLOWBOARD / 開始協作前', 'Label / Small', 'text/on-dark-muted'));
  const card = auto('Task card', 'VERTICAL', { gap: 9, padding: [16, 20], fill: 'bg/surface', radius: 'radius/md' });
  fixed(card, 316, 124);
  const status = auto('Task status', 'HORIZONTAL', { gap: 8 });
  status.counterAxisAlignItems = 'CENTER';
  if (state === 'Success') {
    status.appendChild(icon('Completed check', '<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M7 12l3.4 3.4L17 8.5" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', 20, 'flow/active-strong'));
  } else {
    const dot = figma.createEllipse(); dot.name = 'Status dot'; dot.resize(10, 10); applyFill(dot, 'action/primary'); status.appendChild(dot);
  }
  status.appendChild(text('Status', state === 'Success' ? '已完成' : state === 'Loading' ? '處理中' : '待你確認', 'Body / Small', 'text/secondary'));
  card.appendChild(status);
  card.appendChild(text('Task title', '確認你的電子郵件', 'Heading / Auth Card'));
  card.appendChild(text('Task detail', state === 'Success' ? '現在可以登入 Flowboard' : state === 'Loading' ? '正在核對驗證連結' : '完成驗證即可登入 Flowboard', 'Body / Medium', 'text/secondary'));
  board.appendChild(card);
  panel.appendChild(board);
  panel.appendChild(emailSpacer(130));
  panel.appendChild(text('Brand footer', '把下一步交代清楚，工作就能往前走。', 'Body / Small', 'text/on-dark-muted'));
  return panel;
}

function emailContentBase(name: string): ComponentNode {
  const content = figma.createComponent();
  content.name = name;
  content.description = 'account/EmailVerificationView · Desktop content · native Auto Layout';
  content.layoutMode = 'VERTICAL';
  content.primaryAxisSizingMode = 'FIXED';
  content.counterAxisSizingMode = 'FIXED';
  fixed(content, 934, 900);
  setPadding(content, 140, 140, 60, 208);
  applyFill(content, 'bg/auth');
  return content;
}

function emailDivider(): RectangleNode {
  const rule = figma.createRectangle();
  rule.name = 'Section divider';
  rule.resize(580, 1);
  applyFill(rule, 'border/default');
  return rule;
}

function emailButton(label: string, disabled = false): InstanceNode {
  const source = componentVariant('Button', disabled ? 'Outline' : 'Primary');
  if (!source) throw new Error('Button component is required for Email Verification');
  const button = source.createInstance();
  button.name = disabled ? 'Resend button / Disabled' : `${label} button`;
  overrideText(button, 'Label', label);
  fixed(button, 280, 52);
  button.primaryAxisAlignItems = 'CENTER';
  button.counterAxisAlignItems = 'CENTER';
  if (disabled) {
    applyFill(button, 'bg/canvas');
    const labelNode = button.findOne((node) => node.type === 'TEXT' && node.name === 'Label') as TextNode | null;
    if (labelNode) applyFill(labelNode, 'text/secondary');
  }
  return button;
}

function emailNoticeVariant(state: EmailNoticeState): ComponentNode {
  const content = emailContentBase(`State=${state}`);
  content.description = 'account/EmailVerificationNotice · Ready/Cooldown · uses shadcn-vue/Button instance';
  content.appendChild(text('Eyebrow', '登入帳號 / 電子郵件驗證', 'Body / Small', 'text/secondary'));
  content.appendChild(emailSpacer(34));
  content.appendChild(text('Title', '請先驗證電子郵件', 'Heading / Auth Display'));
  content.appendChild(emailSpacer(8));
  const intro = auto('Introduction', 'VERTICAL', { gap: 3 });
  intro.appendChild(text('Reason', '你的帳號尚未完成電子郵件驗證。', 'Body / Large', 'text/secondary'));
  intro.appendChild(text('Instruction', state === 'Ready'
    ? '請寄送驗證信，完成驗證後再登入。'
    : '先開啟驗證信中的連結，完成驗證後再登入。', 'Body / Large', 'text/secondary'));
  content.appendChild(intro);
  content.appendChild(emailSpacer(72));
  content.appendChild(text('Email label', '登入信箱', 'Body / Small', 'text/secondary'));
  content.appendChild(emailSpacer(14));
  content.appendChild(text('Email address', 'user@example.com', 'Heading / Auth Email'));
  content.appendChild(emailSpacer(18));
  content.appendChild(emailDivider());
  content.appendChild(emailSpacer(42));
  content.appendChild(text('Help title', '已經收到驗證信？', 'Heading / H3'));
  content.appendChild(emailSpacer(5));
  content.appendChild(text('Help instruction', '直接開啟信件中的連結，即可完成驗證。', 'Body / Medium', 'text/secondary'));
  content.appendChild(text('Resend instruction', state === 'Ready'
    ? '如果還沒收到，可以寄送一封新的驗證信。'
    : '如果還沒收到，請檢查垃圾郵件或稍後重新寄送。', 'Body / Medium', 'text/secondary'));
  content.appendChild(emailSpacer(31));
  const action = auto('Verification email action', 'HORIZONTAL', { gap: 22 });
  action.counterAxisAlignItems = 'CENTER';
  action.appendChild(emailButton(state === 'Ready' ? '寄送驗證信' : '重新寄送驗證信', state === 'Cooldown'));
  if (state === 'Cooldown') action.appendChild(text('Cooldown remaining', '00:42 後可再次寄送', 'Body / Medium', 'text/secondary'));
  content.appendChild(action);
  content.appendChild(emailSpacer(49));
  content.appendChild(text('Login link', '已完成驗證？返回登入', 'Body / Medium', 'action/primary-hover'));
  return content;
}

function emailResultVariant(state: EmailResultState): ComponentNode {
  const content = emailContentBase(`State=${state}`);
  content.description = 'account/EmailVerificationResult · Loading/Success · only Success exposes login';
  content.appendChild(text('Eyebrow', `電子郵件驗證 / ${state === 'Loading' ? '處理中' : '已完成'}`, 'Body / Small', 'text/secondary'));
  content.appendChild(emailSpacer(34));
  content.appendChild(text('Title', state === 'Loading' ? '正在驗證你的電子郵件' : '電子郵件驗證成功', 'Heading / Auth Display'));
  content.appendChild(emailSpacer(8));
  const intro = auto('Result message', 'VERTICAL', { gap: 3 });
  intro.appendChild(text('Status detail', state === 'Loading' ? '我們正在確認信件中的驗證連結。' : '你的信箱已完成驗證。', 'Body / Large', 'text/secondary'));
  intro.appendChild(text('Next action', state === 'Loading'
    ? '請稍候，完成後會在這裡顯示結果。'
    : '請返回登入頁，使用帳號與密碼登入 Flowboard。', 'Body / Large', 'text/secondary'));
  content.appendChild(intro);
  content.appendChild(emailSpacer(77));
  content.appendChild(emailDivider());
  content.appendChild(emailSpacer(35));
  content.appendChild(text('Section title', state === 'Loading' ? '驗證進行中' : '下一步', 'Heading / H3'));
  content.appendChild(emailSpacer(5));
  content.appendChild(text('Section detail', state === 'Loading'
    ? '不需要重新開啟連結或重複送出請求。'
    : '登入後，就能開始使用 Flowboard。', 'Body / Medium', 'text/secondary'));
  content.appendChild(emailSpacer(33));
  if (state === 'Success') {
    content.appendChild(emailButton('前往登入'));
  } else {
    const progress = auto('Verification progress', 'HORIZONTAL', { gap: 14 });
    progress.counterAxisAlignItems = 'CENTER';
    progress.appendChild(icon('Progress ring', '<circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3"/><path d="M12 2a10 10 0 0 1 9 6" stroke="#DF6E51" stroke-width="3" stroke-linecap="round"/>', 24, 'border/default'));
    progress.appendChild(text('Progress label', '驗證中…', 'Body / Medium'));
    content.appendChild(progress);
  }
  return content;
}

function createEmailVerificationComponents(root: FrameNode): void {
  const row = auto('Email Verification components', 'VERTICAL', { gap: 24 });
  tag(row, 'email-verification-components');
  row.appendChild(text('Section title', 'Email Verification', 'Heading / H2'));
  const brandRow = auto('Brand variants', 'HORIZONTAL', { gap: 24 });
  row.appendChild(brandRow);
  componentSets['Email Verification Brand'] = componentSet('Email Verification Brand', (['Pending', 'Loading', 'Success'] as const).map(emailBrandVariant), brandRow);
  const contentRow = auto('Content variants', 'HORIZONTAL', { gap: 24 });
  row.appendChild(contentRow);
  componentSets['Email Verification Notice'] = componentSet('Email Verification Notice', (['Ready', 'Cooldown'] as const).map(emailNoticeVariant), contentRow);
  componentSets['Email Verification Result'] = componentSet('Email Verification Result', (['Loading', 'Success'] as const).map(emailResultVariant), contentRow);
  root.appendChild(row);
}

function emailVerificationScreen(state: 'Ready' | 'Cooldown' | 'Loading' | 'Success'): FrameNode {
  const screen = auto(`Auth / Email Verification / ${state} / 1440×900`, 'HORIZONTAL', { fill: 'bg/auth' });
  fixed(screen, 1440, 900);
  const brandState: EmailBrandState = state === 'Success' ? 'Success' : state === 'Loading' ? 'Loading' : 'Pending';
  const brand = componentVariant('Email Verification Brand', `State=${brandState}`);
  const content = componentVariant(state === 'Ready' || state === 'Cooldown' ? 'Email Verification Notice' : 'Email Verification Result', `State=${state}`);
  if (!brand || !content) throw new Error(`Email Verification component missing for ${state}`);
  screen.appendChild(brand.createInstance());
  screen.appendChild(content.createInstance());
  return screen;
}

function emailVerificationSection(): FrameNode {
  const section = auto('Section / Auth / Email Verification', 'VERTICAL', { gap: 24 });
  tag(section, 'email-verification-screens');
  section.appendChild(text('Section title', 'Auth / Email Verification', 'Heading / H2'));
  const row = auto('Screens / Auth / Email Verification', 'HORIZONTAL', { gap: 48 });
  (['Ready', 'Cooldown', 'Loading', 'Success'] as const).forEach((state) => {
    const screen = emailVerificationScreen(state);
    tag(screen, 'screen');
    row.appendChild(screen);
  });
  section.appendChild(row);
  return section;
}

async function generateEmailVerificationOnly(): Promise<FrameNode> {
  const screensRoot = await existingGeneratedRoot('03 · Screens', 'Flowboard Screens');
  const componentsRoot = await existingGeneratedRoot('02 · Components', 'Flowboard Components');
  if (!screensRoot || !componentsRoot) throw new Error('Existing Flowboard Screens and Components are required; run Generate All first.');
  await buildFoundations();
  await hydrateComponentCache();
  const oldScreen = screensRoot.children.find((child) => child.getPluginData(PLUGIN_KEY) === 'email-verification-screens');
  oldScreen?.remove();
  await figma.setCurrentPageAsync(componentsRoot.parent as PageNode);
  const oldComponents = componentsRoot.children.find((child) => child.getPluginData(PLUGIN_KEY) === 'email-verification-components');
  oldComponents?.remove();
  createEmailVerificationComponents(componentsRoot);
  await figma.setCurrentPageAsync(screensRoot.parent as PageNode);
  const signupIndex = screensRoot.children.findIndex((child) => child.name === 'Section / Auth / Signup');
  screensRoot.insertChild(signupIndex < 0 ? screensRoot.children.length : signupIndex + 1, emailVerificationSection());
  return screensRoot;
}

type RecoveryState = 'Request' | 'Accepted' | 'Rate limited' | 'Reset' | 'Invalid link' | 'Success';
type RecoveryViewport = 'Desktop' | 'Mobile';

const recoverySectionName = 'Auth / Password Recovery';
const recoveryScreensTag = 'password-recovery-screens';
const recoveryComponentsTag = 'password-recovery-components';
const recoveryBrandName = 'Password Recovery Brand';
const recoveryStatusName = 'Password Recovery Status';
const recoveryIconPaths = {
  Mail: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>',
  Lock: '<path d="M8 10V7a4 4 0 0 1 8 0v3"/><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M12 14.5v2"/>',
  Clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5l3 1.5"/>',
  Warning: '<path d="M10.3 4.5a2 2 0 0 1 3.4 0l7.6 13a2 2 0 0 1-1.7 3H4.4a2 2 0 0 1-1.7-3z"/><path d="M12 9v4m0 3.5h.01"/>',
  Check: '<path d="m5 12 4 4L19 6"/>',
} as const;

const recoveryStates = {
  Request: { title: '忘記密碼', status: 'Mail' },
  Accepted: { title: '申請已受理', status: 'Accepted' },
  'Rate limited': { title: '忘記密碼', status: 'Mail' },
  Reset: { title: '設定新密碼', status: 'Lock' },
  'Invalid link': { title: '此重設連結已無法使用', status: 'Warning' },
  Success: { title: '密碼已重設', status: 'Check' },
} as const;

const recoveryResults = {
  Accepted: { copy: '若此信箱符合重設條件，我們會寄送重設連結。\n請查看收件匣與垃圾郵件。', action: '返回登入', secondary: '修改電子郵件' },
  'Invalid link': { copy: '連結可能已過期、使用過，或已被新的連結取代。', action: '重新申請重設連結', secondary: '返回登入' },
  Success: { copy: '請使用新密碼重新登入。', action: '前往登入', secondary: null },
} as const;

function recoveryIcon(name: keyof typeof recoveryIconPaths, size: number, color: string): FrameNode {
  return icon(`${name} icon`, `<g stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${recoveryIconPaths[name]}</g>`, size, color);
}

function recoveryRectangle(name: string, width: number, height: number, fill: string, radius: number): RectangleNode {
  const rect = figma.createRectangle();
  rect.name = name;
  rect.resize(width, height);
  rect.cornerRadius = radius;
  applyFill(rect, fill);
  return rect;
}

function recoveryLogo(dark: boolean): FrameNode {
  const logo = auto('Flowboard logo', 'HORIZONTAL', { gap: 6 });
  logo.counterAxisAlignItems = 'MAX';
  logo.appendChild(recoveryRectangle('Coral mark', 18, 25, 'action/primary', 4));
  logo.appendChild(recoveryRectangle('Mint mark', 18, 17, 'flow/active', 4));
  const wordmark = auto('Wordmark', 'HORIZONTAL', { padding: [0, 0, 0, 8] });
  wordmark.appendChild(text('Flowboard', 'Flowboard', 'Heading / H2', dark ? 'text/on-dark' : 'text/primary'));
  logo.appendChild(wordmark);
  return logo;
}

function recoveryBrandComponent(): ComponentNode {
  const brand = figma.createComponent();
  brand.name = recoveryBrandName;
  brand.description = 'Desktop brand panel for account recovery. Illustration uses editable rectangles and icon vectors.';
  brand.layoutMode = 'VERTICAL';
  fixed(brand, 506, 900);
  setPadding(brand, 60, 0, 0, 72);
  applyFill(brand, 'bg/dark');
  brand.appendChild(recoveryLogo(true));
  brand.appendChild(emailSpacer(225));

  const artwork = figma.createFrame();
  artwork.name = 'Account recovery illustration';
  artwork.resize(370, 258);
  artwork.fills = [];
  brand.appendChild(artwork);

  const place = (node: SceneNode, x: number, y: number): void => {
    artwork.appendChild(node);
    node.x = x;
    node.y = y;
  };
  const shadow = recoveryRectangle('Board shadow', 362, 246, 'text/on-coral', 18);
  shadow.opacity = 0.26;
  place(shadow, 8, 12);
  const board = recoveryRectangle('Board', 362, 246, 'bg/auth-card', 18);
  board.strokes = [solid('#54617C')];
  place(board, 0, 0);
  place(recoveryRectangle('Toolbar divider', 362, 1, 'bg/dark-raised', 0), 0, 46);
  (['action/primary', 'flow/active', 'text/tertiary'] as const).forEach((color, index) => {
    place(recoveryRectangle('Toolbar status', 8, 8, color, 4), 20 + index * 16, 19);
  });
  place(recoveryRectangle('Toolbar handle', 46, 6, 'bg/dark-raised', 3), 292, 20);
  for (const [x, y] of [[22, 184], [206, 69]]) {
    const outline = recoveryRectangle('Empty task', 134, 32, 'bg/auth-card', 9);
    outline.strokes = [solid('#54617C')];
    place(outline, x, y);
  }
  place(icon('Dotted connection', '<path d="M0 3h16a12 12 0 0 1 12 12v31a12 12 0 0 0 12 12h10" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 6" stroke-linecap="round"/>', 50, 'flow/active', '0 0 50 58'), 156, 112);
  const tasks = [
    { name: 'Mail', x: 22, y: 69, fill: 'action/primary-soft', color: 'category/coral' },
    { name: 'Lock', x: 206, y: 119, fill: 'flow/active-soft', color: 'category/mint' },
  ] as const;
  for (const task of tasks) {
    const card = auto(`${task.name} task`, 'VERTICAL', { gap: 8, padding: [14], fill: 'bg/auth', radius: 'radius/md' });
    fixed(card, 134, 97);
    const marker = auto(`${task.name} marker`, 'HORIZONTAL', { fill: task.fill, radius: 'radius/sm' });
    fixed(marker, 37, 36);
    marker.primaryAxisAlignItems = marker.counterAxisAlignItems = 'CENTER';
    marker.appendChild(recoveryIcon(task.name, 24, task.color));
    card.appendChild(marker);
    const lines = auto('Task text illustration', 'VERTICAL', { gap: 7, padding: [4, 0, 0] });
    lines.appendChild(recoveryRectangle('Title line', 87, 5, 'text/tertiary', 2.5));
    lines.appendChild(recoveryRectangle('Detail line', 56, 4, 'border/strong', 2));
    card.appendChild(lines);
    place(card, task.x, task.y);
  }
  return brand;
}

function createPasswordRecoveryComponents(root: FrameNode): FrameNode {
  const group = auto('Password Recovery components', 'VERTICAL', { gap: 24 });
  tag(group, recoveryComponentsTag);
  root.appendChild(group);
  group.appendChild(text('Section title', 'Password Recovery', 'Heading / H2'));
  const brand = recoveryBrandComponent();
  tag(brand, 'component');
  group.appendChild(brand);
  standaloneComponents[recoveryBrandName] = brand;

  const indicators = [
    { state: 'Mail', icon: 'Mail', fill: 'action/primary-soft', color: 'category/coral' },
    { state: 'Accepted', icon: 'Mail', fill: 'flow/active-soft', color: 'category/mint' },
    { state: 'Lock', icon: 'Lock', fill: 'action/primary-soft', color: 'category/coral' },
    { state: 'Warning', icon: 'Warning', fill: 'feedback/danger-soft', color: 'feedback/danger' },
    { state: 'Check', icon: 'Check', fill: 'flow/active-soft', color: 'category/mint' },
  ] as const;
  const statusVariants = indicators.map(({ state, icon: symbol, fill, color }) => {
    const marker = figma.createComponent();
    marker.name = `State=${state}`;
    marker.layoutMode = 'HORIZONTAL';
    fixed(marker, 56, 56);
    marker.primaryAxisAlignItems = marker.counterAxisAlignItems = 'CENTER';
    setRadius(marker, 'radius/lg');
    applyFill(marker, fill);
    marker.appendChild(recoveryIcon(symbol, 24, color));
    return marker;
  });
  const row = auto('Status indicators', 'HORIZONTAL', { gap: 24 });
  group.appendChild(row);
  componentSets[recoveryStatusName] = componentSet(recoveryStatusName, statusVariants, row);
  return group;
}

function recoveryField(panel: FrameNode, width: number, label: string, options: { value?: string; helper?: string; filled?: boolean } = {}): void {
  const variant = componentVariant('Input', options.filled ? 'State=Filled' : 'State=Default');
  if (!variant) throw new Error('Password Recovery requires the shared Input component.');
  const field = variant.createInstance();
  field.name = label;
  panel.appendChild(field);
  overrideText(field, 'Label', label);
  const value = field.findOne((node) => node.type === 'TEXT' && node.name === 'Value') as TextNode | null;
  if (value) {
    value.visible = options.value !== undefined;
    if (options.value !== undefined) value.characters = options.value;
    value.fontSize = 16;
    value.lineHeight = { unit: 'PIXELS', value: 22 };
    applyFill(value, options.filled ? 'text/primary' : 'text/secondary');
  }
  const helper = field.findOne((node) => node.type === 'TEXT' && node.name === 'Helper') as TextNode | null;
  if (helper) {
    helper.visible = options.helper !== undefined;
    if (options.helper !== undefined) helper.characters = options.helper;
    helper.fontSize = 14;
  }
  field.resize(width, field.height);
  field.layoutSizingVertical = 'HUG';
}

function recoveryButton(panel: FrameNode, width: number, label: string, disabled = false): void {
  const source = componentVariant('Button', disabled ? 'Style=Outline' : 'Style=Primary');
  if (!source) throw new Error('Password Recovery requires the shared Button component.');
  const button = source.createInstance();
  button.name = disabled ? `${label} / Disabled` : label;
  fixed(button, width, 52);
  if (disabled) applyFill(button, 'bg/canvas');
  const caption = button.findOne((node) => node.type === 'TEXT' && node.name === 'Label') as TextNode | null;
  if (caption) {
    caption.characters = label;
    caption.fontSize = 16;
    caption.lineHeight = { unit: 'PIXELS', value: 22 };
    applyFill(caption, disabled ? 'text/secondary' : 'text/on-coral');
  }
  panel.appendChild(button);
}

function recoveryLink(panel: FrameNode, width: number, label: string): void {
  const link = auto(`${label} / Link`, 'HORIZONTAL');
  fixed(link, width, 44);
  link.primaryAxisAlignItems = link.counterAxisAlignItems = 'CENTER';
  const caption = text('Label', label, 'Label / Medium');
  caption.fontSize = 15;
  caption.textDecoration = 'UNDERLINE';
  link.appendChild(caption);
  panel.appendChild(link);
}

function recoveryMessage(content: string, symbol: 'Clock' | 'Lock', width: number): FrameNode {
  const limited = symbol === 'Clock';
  const row = auto(limited ? 'Rate limit notice' : 'All-device sign-out notice', 'HORIZONTAL', { gap: limited ? 12 : 8 });
  row.counterAxisAlignItems = 'CENTER';
  if (limited) {
    fixed(row, width, 48);
    setPadding(row, 0, 14);
    applyFill(row, 'flow/review-soft');
    setRadius(row, 'radius/md');
  }
  const color = limited ? 'category/amber' : 'text/secondary';
  row.appendChild(recoveryIcon(symbol, limited ? 20 : 16, color));
  row.appendChild(text('Notice', content, limited ? 'Label / Medium' : 'Body / Medium', color));
  return row;
}

function recoveryScreen(state: RecoveryState, viewport: RecoveryViewport): FrameNode {
  const mobile = viewport === 'Mobile';
  const [screenWidth, screenHeight] = mobile ? [390, 844] : [1440, 900];
  const width = mobile ? 342 : 450;
  const screen = auto(`Auth / Password Recovery / ${state} / ${viewport} / ${screenWidth}×${screenHeight}`, mobile ? 'VERTICAL' : 'HORIZONTAL', { fill: 'bg/auth' });
  fixed(screen, screenWidth, screenHeight);
  tag(screen, 'screen');
  if (mobile) {
    setPadding(screen, 36, 24, 0, 24);
    screen.appendChild(recoveryLogo(false));
    screen.appendChild(emailSpacer(50));
  } else {
    const brand = localComponent(recoveryBrandName);
    if (!brand) throw new Error('Password Recovery brand component is unavailable.');
    screen.appendChild(brand.createInstance());
  }
  const content = auto('Recovery content', 'VERTICAL');
  if (!mobile) setPadding(content, 170, 0, 0, 208);
  screen.appendChild(content);
  const status = componentVariant(recoveryStatusName, `State=${recoveryStates[state].status}`);
  if (!status) throw new Error(`Password Recovery status component is unavailable for ${state}.`);
  const marker = status.createInstance();
  if (mobile) fixed(marker, 48, 48);
  content.appendChild(marker);
  content.appendChild(emailSpacer(mobile ? 10 : 12));
  const heading = text('Title', recoveryStates[state].title, mobile ? 'Heading / H1' : 'Heading / Auth Display');
  if (mobile) heading.fontSize = 30;
  content.appendChild(heading);

  if (state === 'Request' || state === 'Rate limited') {
    const limited = state === 'Rate limited';
    content.appendChild(emailSpacer(mobile ? 4 : 6));
    content.appendChild(text('Instructions', '輸入帳號的電子郵件，申請密碼重設連結。', 'Body / Large', 'text/secondary'));
    content.appendChild(emailSpacer(mobile ? 38 : 43));
    recoveryField(content, width, '電子郵件', { value: 'you@example.com', filled: limited });
    if (limited) {
      content.appendChild(emailSpacer(18));
      content.appendChild(recoveryMessage('申請次數過多，請在 00:42 後再試。', 'Clock', width));
    }
    content.appendChild(emailSpacer(limited ? 22 : 26));
    recoveryButton(content, width, '申請重設連結', limited);
    content.appendChild(emailSpacer(14));
    recoveryLink(content, width, '返回登入');
  } else if (state === 'Reset') {
    content.appendChild(emailSpacer(mobile ? 30 : 29));
    recoveryField(content, width, '新密碼', { helper: '8–72 個字元' });
    content.appendChild(emailSpacer(8));
    recoveryField(content, width, '確認新密碼');
    content.appendChild(emailSpacer(18));
    content.appendChild(recoveryMessage('重設後，所有裝置都需要重新登入。', 'Lock', width));
    content.appendChild(emailSpacer(16));
    recoveryButton(content, width, '重設密碼');
    content.appendChild(emailSpacer(14));
    recoveryLink(content, width, '返回登入');
  } else {
    const result = recoveryResults[state];
    content.appendChild(emailSpacer(6));
    content.appendChild(text('Result details', result.copy, 'Body / Large', 'text/secondary'));
    content.appendChild(emailSpacer(60));
    recoveryButton(content, width, result.action);
    if (result.secondary) {
      content.appendChild(emailSpacer(14));
      recoveryLink(content, width, result.secondary);
    }
  }
  return screen;
}

function passwordRecoverySection(): FrameNode {
  const section = auto(`Section / ${recoverySectionName}`, 'VERTICAL', { gap: 48 });
  tag(section, recoveryScreensTag);
  section.appendChild(text('Section title', recoverySectionName, 'Heading / H2'));
  const groups = [
    { viewport: 'Desktop', states: ['Request', 'Reset'] },
    { viewport: 'Desktop', states: ['Accepted', 'Invalid link'] },
    { viewport: 'Desktop', states: ['Rate limited', 'Success'] },
    { viewport: 'Mobile', states: ['Request', 'Reset'] },
  ] as const;
  for (const { viewport, states } of groups) {
    const row = auto(`${viewport} / ${states.join(' + ')}`, 'HORIZONTAL', { gap: 48 });
    section.appendChild(row);
    for (const state of states) row.appendChild(recoveryScreen(state, viewport));
  }
  return section;
}

async function hydrateRecoveryTokens(): Promise<void> {
  const colorCollection = await findCollection('Flowboard / Color');
  const layoutCollection = await findCollection('Flowboard / Layout');
  const primitives = await findCollection('Flowboard / Primitives');
  for (const variable of await figma.variables.getLocalVariablesAsync()) {
    if (variable.variableCollectionId === colorCollection?.id) tokenStore.colors[variable.name] = variable;
    if (variable.variableCollectionId === layoutCollection?.id && variable.name.startsWith('radius/')) tokenStore.radii[variable.name] = variable;
  }
  if (colorCollection && primitives && !tokenStore.colors['text/on-coral']) {
    const primitive = await getOrCreateVariable(primitives, 'color/text/on-coral', 'COLOR', hex(colors['text/on-coral']), []);
    tokenStore.colors['text/on-coral'] = await getOrCreateVariable(colorCollection, 'text/on-coral', 'COLOR', { type: 'VARIABLE_ALIAS', id: primitive.id }, ['TEXT_FILL']);
  }
}

async function generatePasswordRecoveryOnly(): Promise<FrameNode> {
  const screensRoot = await existingGeneratedRoot('03 · Screens', 'Flowboard Screens');
  const componentsRoot = await existingGeneratedRoot('02 · Components', 'Flowboard Components');
  if (!screensRoot || !componentsRoot) throw new Error('Open the Flowboard file with existing Screens and Components.');
  await hydrateComponentCache();
  if (!componentSets.Button || !componentSets.Input) throw new Error('Password Recovery requires existing Button and Input components.');
  await hydrateRecoveryTokens();
  const oldComponents = componentsRoot.children.find((child) => child.getPluginData(PLUGIN_KEY) === recoveryComponentsTag);
  const oldScreens = screensRoot.children.find((child) => child.getPluginData(PLUGIN_KEY) === recoveryScreensTag);
  const components = createPasswordRecoveryComponents(componentsRoot);
  await figma.setCurrentPageAsync(screensRoot.parent as PageNode);
  let section: FrameNode | undefined;
  try {
    section = passwordRecoverySection();
    const frames = section.findAll((node) => node.getPluginData(PLUGIN_KEY) === 'screen');
    const desktops = frames.filter((node) => node.width === 1440 && node.height === 900);
    const mobiles = frames.filter((node) => node.width === 390 && node.height === 844);
    if (frames.length !== 8 || desktops.length !== 6 || mobiles.length !== 2 || new Set(frames.map((node) => node.name)).size !== 8) {
      throw new Error('Expected six distinct desktop frames and two distinct mobile frames.');
    }
    const verificationIndex = screensRoot.children.findIndex((child) => child.getPluginData(PLUGIN_KEY) === 'email-verification-screens');
    const index = oldScreens ? screensRoot.children.indexOf(oldScreens) : verificationIndex + 1;
    screensRoot.insertChild(index > 0 ? index : screensRoot.children.length, section);
  } catch (error) {
    section?.remove();
    components.remove();
    throw error;
  }
  oldScreens?.remove();
  await figma.setCurrentPageAsync(componentsRoot.parent as PageNode);
  oldComponents?.remove();
  await figma.setCurrentPageAsync(screensRoot.parent as PageNode);
  return section;
}

function authScreen(kind: 'Login' | 'Signup'): FrameNode {
  const screen = auto(`Auth / ${kind} / 1440×900`, 'HORIZONTAL', { fill: 'bg/auth' });
  fixed(screen, 1440, 900);
  setRadius(screen, 'radius/xl');
  const visual = auto('Product visual', 'VERTICAL', { gap: 28, padding: [56], fill: 'bg/dark' });
  fixed(visual, kind === 'Login' ? 500 : 420, 900);
  visual.appendChild(text('Brand', 'Flowboard', 'Heading / H2', 'text/on-dark'));
  visual.appendChild(text('Tagline', kind === 'Login' ? '不只同步訊息，\n也同步下一步。' : '從第一張卡片，\n開始建立節奏。', 'Heading / H1', 'text/on-dark'));
  visual.appendChild(text('Description', '把工作切成能推進的小塊，讓每個人看見流程正在往哪裡走。', 'Body / Large', 'text/on-dark'));
  screen.appendChild(visual);
  const content = auto('Auth content', 'VERTICAL', { gap: 20, padding: [120, 160], fill: 'bg/auth' });
  fixed(content, 1440 - visual.width, 900);
  content.primaryAxisAlignItems = 'CENTER';
  const form = auto('Form', 'VERTICAL', { gap: 20 });
  fixed(form, kind === 'Login' ? 450 : 480, kind === 'Login' ? 610 : 720);
  form.appendChild(text('Eyebrow', kind === 'Login' ? '登入你的工作區' : '建立帳號', 'Label / Small', 'text/secondary'));
  form.appendChild(text('Title', kind === 'Login' ? '回到正在推進的工作' : '開始你的工作區', 'Heading / H1'));
  form.appendChild(text('Description', kind === 'Login' ? '輸入帳號後，繼續上次停下的地方。' : '只需要一分鐘，之後可以再邀請成員。', 'Body / Medium', 'text/secondary'));
  if (kind === 'Signup') form.appendChild(instance(componentVariant('Input', 'Default'), 'Input'));
  form.appendChild(instance(componentVariant('Input', 'Filled'), 'Input'));
  form.appendChild(instance(componentVariant('Input', 'Default'), 'Input'));
  form.appendChild(instance(componentVariant('Button', 'Primary'), 'Button'));
  form.appendChild(text('Footer link', kind === 'Login' ? '第一次使用？ 建立帳號' : '已經有帳號？ 返回登入', 'Body / Medium', 'text/secondary'));
  content.appendChild(form);
  screen.appendChild(content);
  return screen;
}

function mobileAuthScreen(kind: 'Login' | 'Signup'): FrameNode {
  const screen = auto(`Auth / ${kind} / Mobile / 390×844`, 'VERTICAL', { gap: 24, padding: [32, 24], fill: 'bg/auth' });
  fixed(screen, 390, 844); setRadius(screen, 'radius/xl');
  const brand = auto('Brand', 'HORIZONTAL', { gap: 12 });
  const mark = auto('Logo mark', 'HORIZONTAL', { gap: 6 });
  const coral = figma.createRectangle(); coral.resize(16, 24); coral.cornerRadius = 4; applyFill(coral, 'action/primary');
  const mint = figma.createRectangle(); mint.resize(16, 16); mint.cornerRadius = 4; applyFill(mint, 'flow/active');
  mark.appendChild(coral); mark.appendChild(mint); brand.appendChild(mark); brand.appendChild(text('Wordmark', 'Flowboard', 'Heading / H3')); screen.appendChild(brand);
  const accent = figma.createRectangle(); accent.name = 'Brand accent'; accent.resize(42, 4); accent.cornerRadius = 2; applyFill(accent, 'action/primary'); screen.appendChild(accent);
  screen.appendChild(text('Title', kind === 'Login' ? '回到正在推進的工作' : '建立你的工作區', 'Heading / H1'));
  screen.appendChild(text('Description', kind === 'Login' ? '登入後，接續上次停下的地方。' : '從第一張卡片，開始建立節奏。', 'Body / Medium', 'text/secondary'));
  if (kind === 'Signup') screen.appendChild(instance(componentVariant('Input', 'Default'), 'Display name input'));
  screen.appendChild(instance(componentVariant('Input', 'Filled'), 'Email input'));
  screen.appendChild(instance(componentVariant('Input', 'Default'), 'Password input'));
  if (kind === 'Signup') screen.appendChild(instance(componentVariant('Input', 'Default'), 'Confirm password input'));
  screen.appendChild(instance(componentVariant('Button', 'Primary'), 'Primary action'));
  screen.appendChild(text('Footer link', kind === 'Login' ? '第一次使用？ 建立帳號' : '已經有帳號？ 返回登入', 'Body / Medium', 'text/secondary'));
  return screen;
}

function cardDialogScreen(): FrameNode {
  const canvas = auto('Create Card Dialog / Desktop / 1440×900', 'VERTICAL', { fill: 'bg/canvas' });
  fixed(canvas, 1440, 900);
  const background = boardScreen();
  background.name = 'Board backdrop';
  background.opacity = 0.35;
  canvas.appendChild(background);
  background.layoutPositioning = 'ABSOLUTE';
  const dialog = instance(localComponent('Dialog'), 'Dialog');
  fixed(dialog, 600, 628);
  canvas.appendChild(dialog);
  dialog.layoutPositioning = 'ABSOLUTE';
  dialog.x = 420;
  dialog.y = 136;
  const body = auto('Form content', 'VERTICAL', { gap: 20 });
  body.appendChild(text('Destination', '新增至　準備開始 · 目前 3 張卡片', 'Body / Small', 'text/secondary'));
  body.appendChild(instance(componentVariant('Input', 'Focused'), 'Input'));
  body.appendChild(instance(componentVariant('Input', 'Filled'), 'Input'));
  const actions = auto('Actions', 'HORIZONTAL', { gap: 12 });
  actions.appendChild(instance(componentVariant('Button', 'Outline'), 'Button'));
  actions.appendChild(instance(componentVariant('Button', 'Primary'), 'Button'));
  body.appendChild(actions);
  dialog.appendChild(body);
  return canvas;
}

function mobileBoardScreen(): FrameNode {
  const screen = auto('Board / Mobile / 390×844', 'VERTICAL', { gap: 0, fill: 'bg/canvas' });
  fixed(screen, 390, 844);
  const header = auto('Mobile header', 'HORIZONTAL', { gap: 12, padding: [12, 16], fill: 'bg/dark' });
  fixed(header, 390, 56);
  header.appendChild(text('Back', '←', 'Heading / H3', 'text/on-dark'));
  header.appendChild(text('Brand', 'Flowboard', 'Label / Medium', 'text/on-dark'));
  header.appendChild(instance(componentVariant('Avatar', 'Size=32'), 'Avatar'));
  screen.appendChild(header);
  const content = auto('Main content', 'VERTICAL', { gap: 20, padding: [20, 16], fill: 'bg/canvas' });
  fixed(content, 390, 788);
  const titleRow = auto('Board heading', 'HORIZONTAL'); titleRow.primaryAxisAlignItems = 'SPACE_BETWEEN'; titleRow.resize(358, 40);
  const heading = auto('Board name', 'VERTICAL', { gap: 4 }); heading.appendChild(text('Breadcrumb', 'Flowboard 即時協作　/　主要看板', 'Label / Small', 'text/secondary')); heading.appendChild(text('Title', '產品開發看板', 'Heading / H2')); titleRow.appendChild(heading); titleRow.appendChild(icon('More icon', '<circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/>', 24)); content.appendChild(titleRow);
  content.appendChild(text('Subtitle', '即時同步中', 'Body / Small', 'text/secondary'));
  const column = boardColumn('準備開始', '03', 'flow/ready', [['建立使用者註冊 API', 'Auth · Backend', 'API'], ['登入頁表單驗證', 'Frontend'], ['整理 Socket.IO 事件命名', '文件 · 8 月 16 日']]);
  fixed(column, 358, 620);
  const overflow = auto('Horizontal board overflow', 'HORIZONTAL', { gap: 16 }); overflow.appendChild(column); overflow.appendChild(boardColumn('正在進行', '02', 'flow/active', [])); content.appendChild(overflow);
  const track = auto('Scroll indicator', 'HORIZONTAL', { fill: 'border/strong', radius: 'radius/full' }); fixed(track, 196, 4); const thumb = figma.createRectangle(); thumb.name = 'Scroll thumb'; thumb.resize(84, 4); thumb.cornerRadius = 2; applyFill(thumb, 'bg/dark'); track.appendChild(thumb); content.appendChild(track);
  screen.appendChild(content);
  return screen;
}

function dragStatesScreen(): FrameNode {
  const screen = auto('Board / Drag States / 1520×920', 'VERTICAL', { gap: 20, padding: [40], fill: 'bg/canvas' });
  fixed(screen, 1520, 920);
  screen.appendChild(text('Title', 'BOARD / DRAG & COLLABORATION STATES', 'Heading / H2'));
  const grid = auto('States grid', 'HORIZONTAL', { gap: 20 });
  [['01 / Default', '卡片內容可開啟，只有把手能拖曳。'], ['02 / Dragging', '原位置保留 placeholder，卡片適度浮起。'], ['03 / Valid drop target', '欄位與插入位置同時提供靜態提示。'], ['04 / Soft locked', '只停用這張卡，不鎖整欄或整個 Board。']].forEach(([titleValue, description]) => {
    const state = auto(`State / ${titleValue}`, 'VERTICAL', { gap: 16, padding: [20], fill: 'bg/subtle', radius: 'radius/xl' });
    fixed(state, 344, 300);
    state.appendChild(text('Title', titleValue, 'Heading / H3'));
    state.appendChild(text('Description', description, 'Body / Small', 'text/secondary'));
    state.appendChild(taskCard('Session Cookie 驗證流程', 'Redis · Auth', 'Session'));
    grid.appendChild(state);
  });
  screen.appendChild(grid);
  return screen;
}

function workspaceTabletScreen(): FrameNode {
  const screen = auto('Workspace / Tablet / 768×1024', 'VERTICAL', { fill: 'bg/canvas' });
  fixed(screen, 768, 1024);
  screen.clipsContent = true;
  screen.appendChild(workspaceCompactHeader(768));
  const content = auto('Workspace tablet content', 'VERTICAL', { gap: 20, padding: [32, 24], fill: 'bg/canvas' });
  fixed(content, 768, 960);
  const context = auto('Workspace context', 'VERTICAL', { gap: 8 });
  context.appendChild(text('Eyebrow', '目前工作區', 'Label / Small', 'text/secondary'));
  context.appendChild(workspaceSelector(720));
  content.appendChild(context);

  const pageHeader = auto('Page heading', 'HORIZONTAL');
  fixed(pageHeader, 720, 72);
  pageHeader.primaryAxisAlignItems = 'SPACE_BETWEEN';
  pageHeader.counterAxisAlignItems = 'CENTER';
  const heading = auto('Heading copy', 'VERTICAL', { gap: 4 });
  heading.appendChild(text('Title', '所有專案都在這裡', 'Heading / H1'));
  heading.appendChild(text('Description', '選一個專案，進入主要看板繼續推進。', 'Body / Medium', 'text/secondary'));
  pageHeader.appendChild(heading);
  pageHeader.appendChild(workspacePrimaryAction(184));
  content.appendChild(pageHeader);

  const recentSection = auto('Recent section', 'VERTICAL', { gap: 12 });
  recentSection.appendChild(text('Section title', '最近開啟', 'Heading / H3'));
  const recent = auto('Recent projects', 'HORIZONTAL', { gap: 16 });
  recent.appendChild(workspaceProjectCard('TabletRecent', 'Columns', 'Flowboard 即時協作', '主要看板 · WebSocket 練習', '9 張卡片 · 剛剛'));
  recent.appendChild(workspaceProjectCard('TabletRecent', 'Timeline', '發佈自動化', '主要看板 · CI/CD 與部署檢查', '14 張卡片 · 昨天'));
  recentSection.appendChild(recent);
  content.appendChild(recentSection);

  const allSection = auto('All projects section', 'VERTICAL', { gap: 12 });
  const allHeading = auto('All projects heading', 'VERTICAL', { gap: 2 });
  allHeading.appendChild(text('Section title', '所有專案', 'Heading / H3'));
  allHeading.appendChild(text('Sort label', '依最近更新排序', 'Body / Small', 'text/secondary'));
  allSection.appendChild(allHeading);
  const projectRows = auto('Project rows', 'VERTICAL', { gap: 16 });
  const firstRow = auto('Project row 1', 'HORIZONTAL', { gap: 16 });
  firstRow.appendChild(workspaceProjectCard('TabletGrid', 'Columns', 'Flowboard 即時協作', '主要看板 · WebSocket 練習', '更新於 5 分鐘前'));
  firstRow.appendChild(workspaceProjectCard('TabletGrid', 'Timeline', '發佈自動化', '主要看板 · CI/CD 與部署檢查', '更新於昨天'));
  const secondRow = auto('Project row 2', 'HORIZONTAL', { gap: 16 });
  secondRow.appendChild(workspaceProjectCard('TabletGrid', 'Progress', '技術成長計畫', '主要看板 · .NET、AWS、系統設計', '更新於 8 月 18 日'));
  secondRow.appendChild(workspaceCreateProjectTile());
  projectRows.appendChild(firstRow);
  projectRows.appendChild(secondRow);
  allSection.appendChild(projectRows);
  content.appendChild(allSection);
  screen.appendChild(content);
  return screen;
}

function workspaceProjectOverviewTabletScreen(): FrameNode {
  const screen = auto('Workspace Project Overview / Tablet / 768×1024', 'VERTICAL', { fill: 'bg/canvas' });
  fixed(screen, 768, 1024);
  screen.clipsContent = true;
  screen.appendChild(workspaceCompactHeader(768));

  const content = auto('Workspace project overview tablet content', 'VERTICAL', { gap: 20, padding: [32, 24], fill: 'bg/canvas' });
  fixed(content, 768, 960);
  const context = auto('Workspace context', 'VERTICAL', { gap: 8 });
  context.appendChild(text('Eyebrow', '目前工作區', 'Label / Small', 'text/secondary'));
  context.appendChild(workspaceSelector(720));
  content.appendChild(context);

  const pageHeader = auto('Page heading', 'HORIZONTAL');
  fixed(pageHeader, 720, 72);
  pageHeader.primaryAxisAlignItems = 'SPACE_BETWEEN';
  pageHeader.counterAxisAlignItems = 'CENTER';
  const heading = auto('Heading copy', 'VERTICAL', { gap: 6 });
  heading.appendChild(text('Title', '專案中心', 'Heading / H1'));
  heading.appendChild(text('Description', '選取專案查看成員；進入主要看板是獨立操作。', 'Body / Small', 'text/secondary'));
  pageHeader.appendChild(heading);
  pageHeader.appendChild(projectOverviewAction('Primary', '新增專案', 'Create project', 216));
  content.appendChild(pageHeader);

  const toolbar = auto('Tablet project toolbar', 'VERTICAL', { gap: 8, padding: [12, 16], fill: 'bg/subtle', stroke: 'border/default', radius: 'radius/lg' });
  fixed(toolbar, 720, 100);
  const toolbarRow = auto('Toolbar controls', 'HORIZONTAL', { gap: 8 });
  const search = auto('Search projects', 'HORIZONTAL', { gap: 12, padding: [10, 14], fill: 'bg/surface', stroke: 'border/default', radius: 'radius/md' });
  fixed(search, 300, 40);
  search.appendChild(icon('Search icon', '<circle cx="10" cy="10" r="6" stroke="currentColor" stroke-width="2"/><path d="m15 15 6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 16));
  search.appendChild(text('Placeholder', '搜尋專案', 'Body / Medium', 'text/tertiary'));
  toolbarRow.appendChild(search);
  toolbarRow.appendChild(projectOverviewStatusTab('全部', '3', true));
  toolbarRow.appendChild(projectOverviewStatusTab('進行中', '', false, 'flow/active-strong'));
  toolbarRow.appendChild(projectOverviewStatusTab('暫停', '', false, 'flow/review'));
  toolbarRow.appendChild(projectOverviewStatusTab('完成', '', false, 'flow/done'));
  toolbar.appendChild(toolbarRow);
  toolbar.appendChild(text('Sort label', '依最近更新排序 · 展開後才載入 Project members', 'Body / Small', 'text/secondary'));
  content.appendChild(toolbar);

  const list = auto('Tablet project list', 'VERTICAL', { gap: 16 });
  const listHeader = auto('Tablet list header', 'HORIZONTAL');
  fixed(listHeader, 720, 28);
  listHeader.primaryAxisAlignItems = 'SPACE_BETWEEN';
  listHeader.appendChild(text('List title', '所有專案', 'Heading / H3'));
  listHeader.appendChild(text('Selection hint', '選取專案即可查看成員', 'Body / Small', 'text/secondary'));
  list.appendChild(listHeader);
  list.appendChild(projectOverviewCard('Tablet', 'Expanded', 'Active', 'Flowboard 即時協作', 'Socket.IO 通知與多人 Kanban 協作。'));
  list.appendChild(projectOverviewCard('Tablet', 'Default', 'OnHold', '發佈自動化', 'CI/CD、部署檢查與環境穩定性追蹤。'));
  content.appendChild(list);
  screen.appendChild(content);
  return screen;
}

function workspaceMobileScreen(): FrameNode {
  const screen = auto('Workspace / Mobile / 390×844', 'VERTICAL', { fill: 'bg/canvas' });
  fixed(screen, 390, 844);
  screen.clipsContent = true;
  screen.appendChild(workspaceCompactHeader(390));
  const content = auto('Workspace mobile content', 'VERTICAL', { gap: 16, padding: [24], fill: 'bg/canvas' });
  fixed(content, 390, 780);
  const context = auto('Workspace context', 'VERTICAL', { gap: 8 });
  context.appendChild(text('Eyebrow', '目前工作區', 'Label / Small', 'text/secondary'));
  context.appendChild(workspaceSelector(342));
  content.appendChild(context);
  const heading = auto('Page heading', 'VERTICAL', { gap: 4 });
  heading.appendChild(text('Title', '選一個專案繼續', 'Heading / H1'));
  heading.appendChild(text('Description', '所有專案都集中在這個工作區。', 'Body / Small', 'text/secondary'));
  content.appendChild(heading);
  content.appendChild(workspacePrimaryAction(342));

  const recentSection = auto('Recent section', 'VERTICAL', { gap: 12 });
  recentSection.appendChild(text('Section title', '最近開啟', 'Heading / H3'));
  recentSection.appendChild(workspaceProjectCard('MobileRecent', 'Columns', 'Flowboard 即時協作', '主要看板 · WebSocket 練習', '9 張卡片 · 剛剛開啟'));
  content.appendChild(recentSection);

  const allSection = auto('All projects section', 'VERTICAL', { gap: 12 });
  const allHeading = auto('All projects heading', 'HORIZONTAL');
  fixed(allHeading, 342, 28);
  allHeading.primaryAxisAlignItems = 'SPACE_BETWEEN';
  allHeading.appendChild(text('Section title', '所有專案', 'Heading / H3'));
  allHeading.appendChild(text('Sort label', '最近更新', 'Body / Small', 'text/secondary'));
  allSection.appendChild(allHeading);
  allSection.appendChild(workspaceProjectCard('MobileGrid', 'Timeline', '發佈自動化', '主要看板 · CI/CD 與部署檢查', '14 張卡片'));
  allSection.appendChild(workspaceProjectCard('MobileGrid', 'Progress', '技術成長計畫', '主要看板 · .NET、AWS、系統設計', '本週進度'));
  content.appendChild(allSection);
  screen.appendChild(content);
  return screen;
}

function projectOverviewCard(viewport: ProjectCardViewport, state: ProjectCardState, status: ProjectStatus, titleValue: string, description: string): InstanceNode | FrameNode {
  const card = instance(componentVariant('Project Card', `Viewport=${viewport}, State=${state}, Status=${status}`), 'Project Card');
  overrideText(card, 'Title', titleValue);
  overrideText(card, 'Description', description);
  return card;
}

function projectOverviewSidebar(): FrameNode {
  const sidebar = auto('Project overview sidebar', 'VERTICAL', { gap: 24, padding: [24, 16], fill: 'bg/auth' });
  fixed(sidebar, 256, 844);

  sidebar.appendChild(text('Workspace label', '你的工作區', 'Label / Small', 'text/secondary'));
  const workspace = auto('Workspace context', 'HORIZONTAL', { gap: 12, padding: [12], fill: 'bg/dark', radius: 'radius/lg' });
  fixed(workspace, 224, 56);
  const workspaceAvatar = auto('Workspace avatar', 'HORIZONTAL', { padding: [8], fill: 'action/primary', radius: 'radius/md' });
  fixed(workspaceAvatar, 32, 32);
  workspaceAvatar.appendChild(text('Initial', 'J', 'Label / Medium', 'text/on-dark'));
  workspace.appendChild(workspaceAvatar);
  const workspaceCopy = auto('Workspace copy', 'VERTICAL', { gap: 2 });
  workspaceCopy.appendChild(text('Workspace name', 'Jeffery 的工作區', 'Label / Medium', 'text/on-dark'));
  workspaceCopy.appendChild(text('Workspace meta', '擁有者 · 3 個專案', 'Body / Small', 'text/on-dark-muted'));
  workspace.appendChild(workspaceCopy);
  sidebar.appendChild(workspace);

  const createWorkspace = auto('Create workspace', 'HORIZONTAL', { gap: 12, padding: [10, 12], fill: 'bg/surface', radius: 'radius/md' });
  fixed(createWorkspace, 224, 44);
  createWorkspace.appendChild(icon('Plus icon', '<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 16));
  createWorkspace.appendChild(text('Label', '新增工作區', 'Body / Medium'));
  sidebar.appendChild(createWorkspace);

  sidebar.appendChild(text('Workspace management', '工作區管理', 'Label / Small', 'text/secondary'));
  const navigation = auto('Workspace navigation', 'VERTICAL', { gap: 4 });
  const navItems: Array<[string, string, string]> = [
    ['Projects icon', '專案', '3'],
    ['Members icon', '工作區成員', '5'],
    ['Archive icon', '已封存專案', '1'],
  ];
  navItems.forEach(([iconName, label, count], index) => {
    const item = auto(`Navigation / ${label}`, 'HORIZONTAL', { gap: 12, padding: [10, 12], fill: index === 0 ? 'bg/surface' : 'bg/auth', radius: 'radius/md' });
    fixed(item, 224, 40);
    const iconBody = iconName === 'Projects icon'
      ? '<path d="M3 7h6l2 2h10v10H3z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'
      : iconName === 'Members icon'
        ? '<circle cx="9" cy="8" r="3" stroke="currentColor" stroke-width="2"/><path d="M3 20c0-4 2.5-6 6-6s6 2 6 6M17 7c2 0 4 1.5 4 4M17 14c2.5 0 4 2 4 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
        : '<path d="M3 6h18v14H3zM2 3h20v4H2zM9 12h6" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>';
    item.appendChild(icon(iconName, iconBody, 16, index === 0 ? 'text/primary' : 'text/secondary'));
    item.appendChild(text('Label', label, 'Body / Medium', index === 0 ? 'text/primary' : 'text/secondary'));
    item.appendChild(text('Count', count, 'Body / Small', 'text/secondary'));
    navigation.appendChild(item);
  });
  sidebar.appendChild(navigation);

  const membersSection = auto('Workspace members', 'VERTICAL', { gap: 12 });
  membersSection.appendChild(text('Members label', '工作區成員', 'Label / Small', 'text/secondary'));
  membersSection.appendChild(projectMemberRail(['J', 'M', 'A', 'L', '+1'], 32));
  membersSection.appendChild(text('Members hint', '5 位成員，可分配到不同專案', 'Body / Small', 'text/secondary'));
  sidebar.appendChild(membersSection);
  return sidebar;
}

function projectOverviewStatusTab(label: string, count: string, active: boolean, colorName?: string): FrameNode {
  const tab = auto(`Status filter / ${label}`, 'HORIZONTAL', { gap: 8, padding: [10, 14], fill: active ? 'bg/dark' : 'bg/surface', radius: 'radius/full' });
  fixed(tab, label === '全部' ? 80 : 92, 40);
  if (!active && colorName) {
    const dot = figma.createEllipse();
    dot.name = 'Status dot';
    dot.resize(8, 8);
    applyFill(dot, colorName);
    tab.appendChild(dot);
  }
  tab.appendChild(text('Label', `${label} ${count}`, 'Label / Small', active ? 'text/on-dark' : 'text/primary'));
  return tab;
}

function projectOverviewToolbar(): FrameNode {
  const toolbar = auto('Project toolbar', 'HORIZONTAL', { gap: 16, padding: [12, 16], fill: 'bg/subtle', stroke: 'border/default', radius: 'radius/lg' });
  fixed(toolbar, 1104, 64);
  toolbar.primaryAxisAlignItems = 'SPACE_BETWEEN';
  const search = auto('Search projects', 'HORIZONTAL', { gap: 12, padding: [10, 14], fill: 'bg/surface', stroke: 'border/default', radius: 'radius/md' });
  fixed(search, 296, 40);
  search.appendChild(icon('Search icon', '<circle cx="10" cy="10" r="6" stroke="currentColor" stroke-width="2"/><path d="m15 15 6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 16));
  search.appendChild(text('Placeholder', '搜尋專案', 'Body / Medium', 'text/tertiary'));
  const filters = auto('Status filters', 'HORIZONTAL', { gap: 8 });
  filters.appendChild(projectOverviewStatusTab('全部', '3', true));
  filters.appendChild(projectOverviewStatusTab('進行中', '1', false, 'flow/active-strong'));
  filters.appendChild(projectOverviewStatusTab('暫停', '1', false, 'flow/review'));
  filters.appendChild(projectOverviewStatusTab('完成', '1', false, 'flow/done'));
  const sorting = auto('Project sorting', 'VERTICAL', { gap: 2 });
  sorting.appendChild(text('Sort label', '依最近更新排序', 'Body / Small', 'text/secondary'));
  sorting.appendChild(text('Visible count', '3 個可見專案', 'Label / Small', 'text/secondary'));
  toolbar.appendChild(search);
  toolbar.appendChild(filters);
  toolbar.appendChild(sorting);
  return toolbar;
}

function projectOverviewAction(style: 'Primary' | 'Outline', label: string, name: string, width: number): InstanceNode | FrameNode {
  const button = instance(componentVariant('Button', style), name);
  fixed(button, width, 44);
  overrideText(button, 'Label', label);
  return button;
}

function workspaceProjectOverviewDesktopScreen(): FrameNode {
  const screen = auto('Workspace Project Overview / Desktop / 1440×900', 'VERTICAL', { fill: 'bg/canvas' });
  fixed(screen, 1440, 900);
  setRadius(screen, 'radius/xl');
  screen.appendChild(appHeader());
  const shell = auto('Project overview shell', 'HORIZONTAL');
  fixed(shell, 1440, 844);
  shell.appendChild(projectOverviewSidebar());

  const main = auto('Project overview main', 'VERTICAL', { gap: 24, padding: [32, 40, 40, 40], fill: 'bg/canvas' });
  fixed(main, 1184, 844);
  const pageHeader = auto('Project overview header', 'HORIZONTAL');
  fixed(pageHeader, 1104, 84);
  pageHeader.primaryAxisAlignItems = 'SPACE_BETWEEN';
  const heading = auto('Page heading', 'VERTICAL', { gap: 8 });
  heading.appendChild(text('Breadcrumb', 'JEFFERY 的工作區 / 專案', 'Label / Small', 'text/secondary'));
  heading.appendChild(text('Title', '專案中心', 'Heading / H1'));
  heading.appendChild(text('Description', '選擇專案進入主要看板，或查看各專案的協作成員。', 'Body / Medium', 'text/secondary'));
  pageHeader.appendChild(heading);
  const actions = auto('Project overview actions', 'HORIZONTAL', { gap: 12 });
  actions.appendChild(projectOverviewAction('Outline', '邀請成員', 'Invite members', 156));
  actions.appendChild(projectOverviewAction('Primary', '新增專案', 'Create project', 208));
  pageHeader.appendChild(actions);
  main.appendChild(pageHeader);
  main.appendChild(projectOverviewToolbar());

  const content = auto('Project overview content', 'HORIZONTAL', { gap: 24 });
  const list = auto('Project list', 'VERTICAL', { gap: 16 });
  fixed(list, 704, 548);
  list.appendChild(text('List title', '所有專案', 'Heading / H3'));
  list.appendChild(projectOverviewCard('Desktop', 'Selected', 'Active', 'Flowboard 即時協作', 'Socket.IO 即時通知與多人 Kanban 協作練習。'));
  list.appendChild(projectOverviewCard('Desktop', 'Default', 'OnHold', '發佈自動化', 'CI/CD、部署檢查與環境穩定性追蹤。'));
  list.appendChild(projectOverviewCard('Desktop', 'Default', 'Completed', '技術成長計畫', '.NET、AWS 與系統設計學習路線。'));
  content.appendChild(list);
  content.appendChild(instance(localComponent('Selected Project Members'), 'Selected project members'));
  main.appendChild(content);
  shell.appendChild(main);
  screen.appendChild(shell);
  return screen;
}

function projectOverviewMobileHeader(): FrameNode {
  const header = auto('Project overview mobile header', 'HORIZONTAL', { gap: 12, padding: [16, 20], fill: 'bg/dark' });
  fixed(header, 390, 64);
  header.primaryAxisAlignItems = 'SPACE_BETWEEN';
  const brand = auto('Mobile brand', 'HORIZONTAL', { gap: 12 });
  brand.appendChild(icon('Menu icon', '<path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 20, 'text/on-dark'));
  const mark = auto('Logo mark', 'HORIZONTAL', { gap: 4 });
  const coral = figma.createRectangle(); coral.resize(14, 22); coral.cornerRadius = 4; applyFill(coral, 'action/primary');
  const mint = figma.createRectangle(); mint.resize(14, 14); mint.cornerRadius = 4; applyFill(mint, 'flow/active');
  mark.appendChild(coral); mark.appendChild(mint);
  brand.appendChild(mark);
  brand.appendChild(text('Wordmark', 'Flowboard', 'Heading / H3', 'text/on-dark'));
  const actions = auto('Mobile header actions', 'HORIZONTAL', { gap: 12 });
  actions.appendChild(instance(componentVariant('Notification Trigger', 'State=Unread'), 'Notification trigger'));
  actions.appendChild(instance(componentVariant('Avatar', 'Size=32'), 'Avatar'));
  header.appendChild(brand);
  header.appendChild(actions);
  return header;
}

function workspaceProjectOverviewMobileScreen(): FrameNode {
  const screen = auto('Workspace Project Overview / Mobile / 390×844', 'VERTICAL', { fill: 'bg/canvas' });
  fixed(screen, 390, 844);
  setRadius(screen, 'radius/xl');
  screen.clipsContent = true;
  screen.appendChild(projectOverviewMobileHeader());
  const content = auto('Project overview mobile content', 'VERTICAL', { gap: 16, padding: [24] });
  fixed(content, 390, 780);

  const workspace = auto('Mobile workspace context', 'HORIZONTAL', { gap: 12, padding: [10], fill: 'bg/subtle', stroke: 'border/default', radius: 'radius/lg' });
  fixed(workspace, 342, 52);
  const avatar = auto('Workspace avatar', 'HORIZONTAL', { padding: [8], fill: 'action/primary', radius: 'radius/md' });
  fixed(avatar, 32, 32);
  avatar.appendChild(text('Initial', 'J', 'Label / Medium', 'text/on-dark'));
  workspace.appendChild(avatar);
  const copy = auto('Workspace copy', 'VERTICAL', { gap: 2 });
  copy.appendChild(text('Workspace name', 'Jeffery 的工作區', 'Label / Medium'));
  copy.appendChild(text('Workspace meta', '3 個專案 · 5 位成員', 'Label / Small', 'text/secondary'));
  workspace.appendChild(copy);
  workspace.appendChild(icon('Chevron down', '<path d="m6 9 6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', 16));
  content.appendChild(workspace);

  const heading = auto('Mobile page heading', 'VERTICAL', { gap: 6 });
  heading.appendChild(text('Title', '專案中心', 'Heading / H1'));
  heading.appendChild(text('Description', '選擇專案進入主要看板。', 'Body / Small', 'text/secondary'));
  content.appendChild(heading);
  content.appendChild(projectOverviewAction('Primary', '新增專案', 'Create project', 342));
  const search = auto('Mobile project search', 'HORIZONTAL', { gap: 12, padding: [12, 14], fill: 'bg/surface', stroke: 'border/default', radius: 'radius/md' });
  fixed(search, 342, 44);
  search.appendChild(icon('Search icon', '<circle cx="10" cy="10" r="6" stroke="currentColor" stroke-width="2"/><path d="m15 15 6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 16));
  search.appendChild(text('Placeholder', '搜尋專案', 'Body / Medium', 'text/tertiary'));
  content.appendChild(search);
  const tabs = auto('Mobile status filters', 'HORIZONTAL', { gap: 8 });
  tabs.appendChild(projectOverviewStatusTab('全部', '3', true));
  tabs.appendChild(projectOverviewStatusTab('進行中', '', false, 'flow/active-strong'));
  tabs.appendChild(projectOverviewStatusTab('暫停', '', false, 'flow/review'));
  tabs.appendChild(projectOverviewStatusTab('完成', '', false, 'flow/done'));
  content.appendChild(tabs);
  const list = auto('Mobile project list', 'VERTICAL', { gap: 16 });
  const listHeader = auto('Mobile list header', 'HORIZONTAL');
  listHeader.primaryAxisAlignItems = 'SPACE_BETWEEN';
  listHeader.appendChild(text('List title', '所有專案', 'Heading / H3'));
  listHeader.appendChild(text('Sort label', '最近更新', 'Body / Small', 'text/secondary'));
  list.appendChild(listHeader);
  list.appendChild(projectOverviewCard('Mobile', 'Expanded', 'Active', 'Flowboard 即時協作', 'Socket.IO 通知與多人 Kanban 協作。'));
  list.appendChild(projectOverviewCard('Mobile', 'Default', 'OnHold', '發佈自動化', 'CI/CD、部署檢查與環境穩定性追蹤。'));
  content.appendChild(list);
  screen.appendChild(content);
  return screen;
}

function workspaceInviteDialogScreen(mobile = false): FrameNode {
  const width = mobile ? 390 : 1440;
  const height = mobile ? 844 : 900;
  const screen = auto(`Workspace Invite / ${mobile ? 'Mobile / 390×844' : 'Desktop / 1440×900'}`, 'VERTICAL', { fill: 'bg/canvas' });
  fixed(screen, width, height);
  screen.clipsContent = true;

  const background = mobile ? workspaceProjectOverviewMobileScreen() : workspaceProjectOverviewDesktopScreen();
  background.name = 'Workspace backdrop';
  screen.appendChild(background);
  background.layoutPositioning = 'ABSOLUTE';
  background.x = 0;
  background.y = 0;

  const scrim = auto('Dialog scrim', 'VERTICAL', { fill: 'bg/dark' });
  fixed(scrim, width, height);
  scrim.opacity = 0.58;
  screen.appendChild(scrim);
  scrim.layoutPositioning = 'ABSOLUTE';
  scrim.x = 0;
  scrim.y = 0;

  const dialog = instance(localComponent(`Workspace Invite Dialog / ${mobile ? 'Mobile' : 'Desktop'}`), 'Workspace Invite Dialog');
  screen.appendChild(dialog);
  dialog.layoutPositioning = 'ABSOLUTE';
  dialog.x = mobile ? 16 : 460;
  dialog.y = mobile ? 150 : 200;
  return screen;
}

function projectAddMemberDialogScreen(mobile = false): FrameNode {
  const width = mobile ? 390 : 1440;
  const height = mobile ? 844 : 900;
  const viewport: ProjectMemberViewport = mobile ? 'Mobile' : 'Desktop';
  const screen = auto(`Project Add Member / ${mobile ? 'Mobile / 390×844' : 'Desktop / 1440×900'}`, 'VERTICAL', { fill: 'bg/canvas' });
  fixed(screen, width, height);
  screen.clipsContent = true;

  const background = mobile ? workspaceProjectOverviewMobileScreen() : workspaceProjectOverviewDesktopScreen();
  background.name = 'Workspace project overview backdrop';
  screen.appendChild(background);
  background.layoutPositioning = 'ABSOLUTE';
  background.x = 0;
  background.y = 0;

  const scrim = auto('Dialog scrim', 'VERTICAL', { fill: 'bg/dark' });
  fixed(scrim, width, height);
  scrim.opacity = 0.58;
  screen.appendChild(scrim);
  scrim.layoutPositioning = 'ABSOLUTE';
  scrim.x = 0;
  scrim.y = 0;

  const dialog = instance(componentVariant('Project Add Member Dialog', `Viewport=${viewport}, State=Default`), 'Project add member dialog');
  screen.appendChild(dialog);
  dialog.layoutPositioning = 'ABSOLUTE';
  dialog.x = mobile ? 16 : 420;
  dialog.y = mobile ? 34 : 82;
  return screen;
}

function projectAddMemberStatesScreen(): FrameNode {
  const screen = auto('Project Add Member / Runtime States / 1440×1840', 'VERTICAL', { gap: 24, padding: [40], fill: 'bg/canvas' });
  fixed(screen, 1440, 1840);
  screen.appendChild(text('Title', 'PROJECT ADD MEMBER / RUNTIME STATES', 'Heading / H2'));
  screen.appendChild(text(
    'Description',
    '候選人從 workspace members 載入；已加入專案者 disabled，送出僅允許 EDITOR 或 VIEWER。',
    'Body / Medium',
    'text/secondary',
  ));
  const rows = auto('Add member states', 'VERTICAL', { gap: 32 });
  const states: ProjectAddMemberState[] = ['Loading', 'Empty', 'Error', 'Processing'];
  for (let index = 0; index < states.length; index += 2) {
    const row = auto(`State row ${index / 2 + 1}`, 'HORIZONTAL', { gap: 32 });
    states.slice(index, index + 2).forEach((state) => {
      const panel = auto(`State / ${state}`, 'VERTICAL', { gap: 12 });
      panel.appendChild(text('State label', state, 'Heading / H3'));
      panel.appendChild(instance(componentVariant('Project Add Member Dialog', `Viewport=Desktop, State=${state}`), `Project add member ${state}`));
      row.appendChild(panel);
    });
    rows.appendChild(row);
  }
  screen.appendChild(rows);
  return screen;
}

function notificationDropdownScreen(mobile = false): FrameNode {
  const width = mobile ? 390 : 1440;
  const height = mobile ? 844 : 900;
  const screen = auto(`Notification Dropdown / ${mobile ? 'Mobile / 390×844' : 'Desktop / 1440×900'}`, 'VERTICAL', { fill: 'bg/canvas' });
  fixed(screen, width, height);
  screen.clipsContent = true;

  const background = mobile ? workspaceProjectOverviewMobileScreen() : workspaceProjectOverviewDesktopScreen();
  background.name = 'Workspace backdrop';
  screen.appendChild(background);
  background.layoutPositioning = 'ABSOLUTE';
  background.x = 0;
  background.y = 0;

  const dropdown = instance(
    componentVariant('Notification Dropdown', `Viewport=${mobile ? 'Mobile' : 'Desktop'}, State=Default`),
    'Notification Dropdown',
  );
  screen.appendChild(dropdown);
  dropdown.layoutPositioning = 'ABSOLUTE';
  dropdown.x = mobile ? 16 : 1008;
  dropdown.y = 68;
  return screen;
}

function workspaceInvitationDetailDialogScreen(mobile = false): FrameNode {
  const width = mobile ? 390 : 1440;
  const height = mobile ? 844 : 900;
  const screen = auto(`Workspace Invitation Detail Dialog / ${mobile ? 'Mobile / 390×844' : 'Desktop / 1440×900'}`, 'VERTICAL', { fill: 'bg/canvas' });
  fixed(screen, width, height);
  screen.clipsContent = true;

  const background = mobile ? workspaceProjectOverviewMobileScreen() : workspaceProjectOverviewDesktopScreen();
  background.name = 'Workspace backdrop';
  screen.appendChild(background);
  background.layoutPositioning = 'ABSOLUTE';
  background.x = 0;
  background.y = 0;

  const scrim = auto('Dialog scrim', 'VERTICAL', { fill: 'bg/dark' });
  fixed(scrim, width, height);
  scrim.opacity = 0.58;
  screen.appendChild(scrim);
  scrim.layoutPositioning = 'ABSOLUTE';
  scrim.x = 0;
  scrim.y = 0;

  const dialog = instance(
    componentVariant('Workspace Invitation Detail Dialog', `Viewport=${mobile ? 'Mobile' : 'Desktop'}, State=Pending`),
    'Workspace invitation detail dialog',
  );
  screen.appendChild(dialog);
  dialog.layoutPositioning = 'ABSOLUTE';
  dialog.x = mobile ? 16 : 460;
  dialog.y = mobile ? 137 : 222;
  return screen;
}

function workspaceInvitationDetailDialogStatesScreen(): FrameNode {
  const screen = auto('Workspace Invitation Detail Dialog / States / 1440×1660', 'VERTICAL', { gap: 24, padding: [40], fill: 'bg/canvas' });
  fixed(screen, 1440, 1660);
  screen.appendChild(text('Title', 'WORKSPACE INVITATION DETAIL DIALOG / STATES', 'Heading / H2'));
  screen.appendChild(text(
    'Description',
    '由 notificationId 載入最新邀請詳情；通知只管理已讀，Dialog 管理資源狀態與接受／婉拒。',
    'Body / Medium',
    'text/secondary',
  ));

  const rows = auto('Invitation detail states', 'VERTICAL', { gap: 32 });
  const states: InvitationDetailState[] = ['Loading', 'Pending', 'Responding', 'Accepted', 'Declined', 'Unavailable'];
  for (let index = 0; index < states.length; index += 2) {
    const row = auto(`State row ${index / 2 + 1}`, 'HORIZONTAL', { gap: 32 });
    states.slice(index, index + 2).forEach((state) => {
      const panel = auto(`State / ${state}`, 'VERTICAL', { gap: 12 });
      panel.appendChild(text('State label', state, 'Heading / H3'));
      panel.appendChild(instance(componentVariant('Workspace Invitation Detail Dialog', `Viewport=Desktop, State=${state}`), `Invitation detail ${state}`));
      row.appendChild(panel);
    });
    rows.appendChild(row);
  }
  screen.appendChild(rows);
  return screen;
}

function projectMemberAddedNotificationDetailScreen(mobile = false): FrameNode {
  const width = mobile ? 390 : 1440;
  const height = mobile ? 844 : 900;
  const viewport: NotificationViewport = mobile ? 'Mobile' : 'Desktop';
  const screen = auto(
    `Project Member Added Notification Detail / ${mobile ? 'Mobile / 390×844' : 'Desktop / 1440×900'}`,
    'VERTICAL',
    { fill: 'bg/canvas' },
  );
  fixed(screen, width, height);
  screen.clipsContent = true;

  const background = mobile
    ? workspaceProjectOverviewMobileScreen()
    : workspaceProjectOverviewDesktopScreen();
  background.name = 'Workspace project overview backdrop';
  screen.appendChild(background);
  background.layoutPositioning = 'ABSOLUTE';
  background.x = 0;
  background.y = 0;

  const scrim = auto('Dialog scrim', 'VERTICAL', { fill: 'bg/dark' });
  fixed(scrim, width, height);
  scrim.opacity = mobile ? 0.52 : 0.5;
  screen.appendChild(scrim);
  scrim.layoutPositioning = 'ABSOLUTE';
  scrim.x = 0;
  scrim.y = 0;

  const dialog = instance(
    componentVariant('Project Member Added Notification Detail Dialog', `Viewport=${viewport}`),
    'Project member added notification detail dialog',
  );
  screen.appendChild(dialog);
  dialog.layoutPositioning = 'ABSOLUTE';
  dialog.x = mobile ? 16 : 460;
  dialog.y = mobile ? 96 : 148;
  return screen;
}

function notificationItemInteractionsScreen(): FrameNode {
  const screen = auto('Notification Item / Interaction Contract / 1440×900', 'VERTICAL', { gap: 24, padding: [40], fill: 'bg/canvas' });
  fixed(screen, 1440, 900);
  screen.appendChild(text('Title', 'NOTIFICATION ITEM / INTERACTION CONTRACT', 'Heading / H2'));
  screen.appendChild(text('Description', '通知內容與已讀控制是兩個獨立操作目標；Type 只決定內容區點擊後開啟的 domain UI。', 'Body / Medium', 'text/secondary'));

  const examples = auto('Interaction examples', 'HORIZONTAL', { gap: 32 });
  const itemPanel = auto('Independent targets', 'VERTICAL', { gap: 14, padding: [20], fill: 'bg/surface', radius: 'radius/lg' });
  itemPanel.appendChild(text('Panel title', 'Desktop · Unread', 'Heading / H3'));
  itemPanel.appendChild(instance(componentVariant('Notification Item', 'Viewport=Desktop, State=Unread'), 'Unread notification'));
  itemPanel.appendChild(text('Target note', 'Content action → Workspace Invitation Dialog     Read action → readAt only', 'Body / Small', 'text/secondary'));
  examples.appendChild(itemPanel);

  const routing = auto('Type routing', 'VERTICAL', { gap: 14, padding: [24], fill: 'bg/dark', radius: 'radius/lg' });
  fixed(routing, 480, 286);
  routing.appendChild(text('Routing title', 'Type routing', 'Heading / H3', 'text/on-dark'));
  [
    'WORKSPACE_INVITED → Workspace Invitation Dialog',
    'PROJECT_MEMBER_ADDED → Project Member Added Detail Dialog',
    'CARD_ASSIGNED → Card Detail',
    'CARD_MENTIONED → Card comment anchor',
    'CARD_REMINDER → Card Detail',
  ].forEach((route) => routing.appendChild(text('Route', route, 'Body / Small', 'text/on-dark-muted')));
  routing.appendChild(text('API contract', 'Client sends notificationId only; backend resolves Type, resource and authorization.', 'Body / Small', 'text/on-dark'));
  examples.appendChild(routing);
  screen.appendChild(examples);

  const semantics = auto('Focus and read semantics', 'VERTICAL', { gap: 12, padding: [24], fill: 'bg/surface', stroke: 'border/default', radius: 'radius/lg' });
  fixed(semantics, 1130, 180);
  semantics.appendChild(text('Semantics title', 'Focus and read semantics', 'Heading / H3'));
  [
    'Enter／Space on content action opens detail; focus moves into the Dialog.',
    'Read action only changes readAt; it never accepts, declines, or navigates.',
    'Closing the Dialog returns focus to the originating notification item.',
    'Mobile content and read targets are each at least 44 × 44.',
  ].forEach((note) => semantics.appendChild(text('Semantic note', `• ${note}`, 'Body / Small', 'text/secondary')));
  screen.appendChild(semantics);
  return screen;
}

function notificationDropdownStatesScreen(): FrameNode {
  const screen = auto('Notification Dropdown / States / 1440×900', 'VERTICAL', { gap: 24, padding: [40], fill: 'bg/canvas' });
  fixed(screen, 1440, 900);
  screen.appendChild(text('Title', 'NOTIFICATION DROPDOWN / RUNTIME STATES', 'Heading / H2'));
  screen.appendChild(text('Description', 'HTTP read model 支援列表、未讀數與已讀操作；Loading／Error 停用已讀動作，Empty 顯示 0 則未讀。', 'Body / Medium', 'text/secondary'));

  const states = auto('Dropdown states', 'HORIZONTAL', { gap: 24 });
  (['Loading', 'Empty', 'Error'] as const).forEach((state) => {
    const panel = auto(`State / ${state}`, 'VERTICAL', { gap: 12 });
    panel.appendChild(text('State label', state, 'Heading / H3'));
    panel.appendChild(instance(componentVariant('Notification Dropdown', `Viewport=Desktop, State=${state}`), `Notification ${state}`));
    states.appendChild(panel);
  });
  screen.appendChild(states);

  const triggers = auto('Trigger states', 'HORIZONTAL', { gap: 20, padding: [20], fill: 'bg/dark', radius: 'radius/lg' });
  (['Default', 'Unread', 'Open'] as const).forEach((state) => {
    const sample = auto(`Trigger / ${state}`, 'VERTICAL', { gap: 8 });
    sample.appendChild(instance(componentVariant('Notification Trigger', `State=${state}`), `Notification trigger ${state}`));
    sample.appendChild(text('Label', state, 'Label / Small', 'text/on-dark-muted'));
    triggers.appendChild(sample);
  });
  screen.appendChild(triggers);
  return screen;
}

function notificationReadActionStatePanel(
  viewport: NotificationViewport,
  scope: NotificationReadScope,
  state: NotificationReadState,
  label: string,
): FrameNode {
  const panelWidth = scope === 'Single' ? 248 : 320;
  const panel = auto(`State / ${label}`, 'VERTICAL', { gap: 12, padding: [16], fill: 'bg/surface', radius: 'radius/lg' });
  fixed(panel, panelWidth, 174);
  panel.appendChild(text('State label', label, 'Label / Medium'));

  const preview = auto('Read action preview', 'HORIZONTAL', { gap: 12, padding: [10], fill: 'bg/subtle', radius: 'radius/md' });
  fixed(preview, panelWidth - 32, 62);
  preview.counterAxisAlignItems = 'CENTER';
  preview.appendChild(instance(
    componentVariant('Notification Read Action', `Viewport=${viewport}, Scope=${scope}, State=${state}`),
    `${scope} read action`,
  ));
  preview.appendChild(text(
    'Preview copy',
    scope === 'Single' ? '通知卡內單筆處理' : 'Dropdown header 批次處理',
    'Body / Small',
    'text/secondary',
  ));
  panel.appendChild(preview);
  panel.appendChild(text(
    'State note',
    state === 'Processing'
      ? '只鎖定目前請求範圍，避免重複送出。'
      : state === 'Complete'
        ? '原地更新未讀樣式與 badge。'
        : state === 'Error'
          ? '保留未讀狀態，提供再次嘗試。'
          : scope === 'Single'
            ? 'Desktop 顯示 tooltip；Mobile 保留 44px 觸控區。'
            : '按鈕位於通知選單 header。',
    'Body / Small',
    'text/secondary',
  ));
  return panel;
}

function notificationReadActionsStatesScreen(): FrameNode {
  const screen = auto('Notification Read Actions / States / 1440×900', 'VERTICAL', { gap: 24, padding: [40], fill: 'bg/canvas' });
  fixed(screen, 1440, 900);
  screen.appendChild(text('Title', 'NOTIFICATION / READ ACTIONS / INTERACTION STATES', 'Heading / H2'));
  screen.appendChild(text(
    'Description',
    '單筆操作只鎖定目標通知；全部已讀會暫停所有已讀操作。成功後原地更新，不關閉通知選單。',
    'Body / Medium',
    'text/secondary',
  ));

  const rows = auto('Read action state rows', 'VERTICAL', { gap: 24 });
  const firstRow = auto('Default and processing states', 'HORIZONTAL', { gap: 24 });
  [
    ['Single', 'Default', 'Single / Default'],
    ['Single', 'Processing', 'Single / Processing'],
    ['Single', 'Complete', 'Single / Complete'],
    ['All', 'Default', 'All / Default'],
  ].forEach(([scope, state, label]) => {
    firstRow.appendChild(notificationReadActionStatePanel('Desktop', scope as NotificationReadScope, state as NotificationReadState, label));
  });
  rows.appendChild(firstRow);

  const secondRow = auto('Completion and recovery states', 'HORIZONTAL', { gap: 24 });
  [
    ['All', 'Processing', 'All / Processing'],
    ['All', 'Complete', 'All / Complete'],
    ['Single', 'Error', 'Single / Error'],
    ['All', 'Error', 'All / Error'],
  ].forEach(([scope, state, label]) => {
    secondRow.appendChild(notificationReadActionStatePanel('Desktop', scope as NotificationReadScope, state as NotificationReadState, label));
  });
  rows.appendChild(secondRow);

  const notes = auto('Read action accessibility notes', 'VERTICAL', { gap: 8, padding: [20], fill: 'bg/dark', radius: 'radius/lg' });
  fixed(notes, 1360, 110);
  notes.appendChild(text('Notes title', 'Focus 與狀態', 'Heading / H3', 'text/on-dark'));
  notes.appendChild(text(
    'Notes copy',
    '單筆成功後焦點移到下一個合理操作；全部成功後焦點保留在完成狀態。Unread 以底色、左側 rail、文字與 dot 同時表達，不只靠顏色。',
    'Body / Small',
    'text/on-dark-muted',
  ));
  screen.appendChild(rows);
  screen.appendChild(notes);
  return screen;
}

function responsiveDialogScreen(): FrameNode {
  const canvas = auto('Create Card Dialog / Mobile / 390×844', 'VERTICAL', { fill: 'bg/canvas' }); fixed(canvas, 390, 844);
  const background = mobileBoardScreen(); background.name = 'Board backdrop'; background.opacity = 0.36; canvas.appendChild(background); background.layoutPositioning = 'ABSOLUTE';
  const sheet = auto('Create card bottom sheet', 'VERTICAL', { gap: 16, padding: [24, 16], fill: 'bg/surface', radius: 'radius/xl' }); fixed(sheet, 390, 710); canvas.appendChild(sheet); sheet.layoutPositioning = 'ABSOLUTE'; sheet.x = 0; sheet.y = 134;
  sheet.appendChild(text('Handle', '━━━━', 'Label / Small', 'text/tertiary'));
  const header = auto('Sheet header', 'HORIZONTAL'); header.primaryAxisAlignItems = 'SPACE_BETWEEN'; header.resize(358, 32); header.appendChild(text('Title', '新增卡片', 'Heading / H2')); header.appendChild(text('Close', '×', 'Heading / H2', 'text/secondary')); sheet.appendChild(header);
  sheet.appendChild(text('Destination', '準備開始 · 目前 3 張卡片', 'Body / Small', 'text/secondary'));
  const titleField = instance(componentVariant('Input', 'Focused'), 'Input'); overrideText(titleField, 'Label', '卡片標題 ＊'); overrideText(titleField, 'Value', '規劃工作區首頁資訊架構'); sheet.appendChild(titleField);
  const category = instance(localComponent('Select'), 'Select'); overrideText(category, 'Value', '後端'); sheet.appendChild(category);
  sheet.appendChild(categoryColorPicker(6));
  sheet.appendChild(instance(componentVariant('Button', 'Primary'), 'Button'));
  return canvas;
}

function categoryColorPicker(columnsPerRow = 10): FrameNode {
  const picker = auto('Category color picker', 'VERTICAL', { gap: 8 });
  picker.appendChild(text('Label', '類別顏色', 'Label / Medium'));
  const rows = auto('Colors', 'VERTICAL', { gap: 12 });
  for (let index = 0; index < categoryColorKeys.length; index += columnsPerRow) {
    const row = auto(`Color row ${index / columnsPerRow + 1}`, 'HORIZONTAL', { gap: 8 });
    categoryColorKeys.slice(index, index + columnsPerRow).forEach((color) => row.appendChild(instance(componentVariant('Category Color', `Color=${color}`), 'Color swatch')));
    rows.appendChild(row);
  }
  picker.appendChild(rows);
  return picker;
}

function fullCreateCardDialog(): FrameNode {
  const canvas = auto('Create Card Dialog / Desktop / 1440×900', 'VERTICAL', { fill: 'bg/canvas' }); fixed(canvas, 1440, 900);
  const background = boardScreen(); background.name = 'Board backdrop'; background.opacity = 0.35; canvas.appendChild(background); background.layoutPositioning = 'ABSOLUTE';
  const dialog = auto('Create card dialog', 'VERTICAL', { gap: 20, padding: [32], fill: 'bg/surface', radius: 'radius/xl' }); fixed(dialog, 600, 760); canvas.appendChild(dialog); dialog.layoutPositioning = 'ABSOLUTE'; dialog.x = 420; dialog.y = 70;
  const titleRow = auto('Dialog header', 'HORIZONTAL'); titleRow.primaryAxisAlignItems = 'SPACE_BETWEEN'; titleRow.resize(536, 36);
  titleRow.appendChild(text('Title', '新增卡片', 'Heading / H2')); titleRow.appendChild(text('Close', '×', 'Heading / H2', 'text/secondary')); dialog.appendChild(titleRow);
  dialog.appendChild(text('Destination label', '新增至欄位', 'Label / Medium')); dialog.appendChild(text('Destination', '準備開始 · 目前 3 張卡片', 'Body / Medium', 'text/secondary'));
  const titleField = instance(componentVariant('Input', 'Focused'), 'Input'); overrideText(titleField, 'Label', '卡片標題 ＊'); overrideText(titleField, 'Value', '規劃工作區首頁資訊架構'); dialog.appendChild(titleField);
  dialog.appendChild(text('Category label', '類別', 'Label / Medium')); const category = instance(localComponent('Select'), 'Select'); overrideText(category, 'Value', '後端'); dialog.appendChild(category);
  dialog.appendChild(categoryColorPicker());
  dialog.appendChild(text('Labels', '標籤：API、Auth（可多選）', 'Body / Medium', 'text/secondary'));
  const actions = auto('Dialog footer', 'HORIZONTAL', { gap: 12 }); actions.primaryAxisAlignItems = 'MAX'; actions.appendChild(instance(componentVariant('Button', 'Outline'), 'Button')); actions.appendChild(instance(componentVariant('Button', 'Primary'), 'Button')); dialog.appendChild(actions);
  return canvas;
}

function cardDetailScreen(mobile = false): FrameNode {
  const width = mobile ? 390 : 1440; const height = mobile ? 844 : 900;
  const screen = auto(`Card Detail / ${mobile ? 'Mobile / 390×844' : 'Desktop / 1440×900'}`, 'VERTICAL', { gap: 0, fill: 'bg/canvas' }); fixed(screen, width, height);
  if (!mobile) screen.appendChild(appHeader());
  else { const header = auto('Mobile header', 'HORIZONTAL', { gap: 12, padding: [12, 16], fill: 'bg/dark' }); fixed(header, 390, 56); header.appendChild(text('Back', '←', 'Heading / H3', 'text/on-dark')); header.appendChild(text('Title', '卡片詳情', 'Label / Medium', 'text/on-dark')); screen.appendChild(header); }
  const content = auto('Card detail content', mobile ? 'VERTICAL' : 'HORIZONTAL', { gap: 24, padding: mobile ? [24, 16] : [40, 72], fill: 'bg/canvas' }); fixed(content, width, height - (mobile ? 56 : 56));
  const main = auto('Card content', 'VERTICAL', { gap: 20, padding: [28], fill: 'bg/surface', radius: 'radius/lg' }); fixed(main, mobile ? 358 : 760, mobile ? 620 : 720); applyStroke(main);
  main.appendChild(text('Breadcrumb', '產品開發看板 / 準備開始', 'Body / Small', 'text/secondary'));
  const badge = instance(componentVariant('Badge', 'API'), 'Badge'); overrideText(badge, 'Label', '後端'); main.appendChild(badge);
  main.appendChild(text('Title', '建立使用者註冊 API', 'Heading / H1'));
  main.appendChild(text('Description', '完成註冊流程、輸入驗證與 API 回應格式，讓登入頁可以串接。', 'Body / Large', 'text/secondary'));
  main.appendChild(text('Labels', '標籤　API　Auth　Backend', 'Body / Medium'));
  main.appendChild(text('Activity', '活動紀錄\nJeffery 建立卡片 · 剛剛\nMia 將卡片移至「準備開始」 · 3 分鐘前', 'Body / Medium', 'text/secondary'));
  content.appendChild(main);
  if (!mobile) { const meta = auto('Card metadata', 'VERTICAL', { gap: 16, padding: [24], fill: 'bg/subtle', radius: 'radius/lg' }); fixed(meta, 360, 360); meta.appendChild(text('Title', '卡片資訊', 'Heading / H3')); meta.appendChild(text('Category', '類別　後端（薄荷綠）', 'Body / Medium')); meta.appendChild(text('Column', '欄位　準備開始', 'Body / Medium')); meta.appendChild(text('Version', '版本　v13', 'Body / Small', 'text/secondary')); content.appendChild(meta); }
  screen.appendChild(content); return screen;
}

function boardTabletScreen(): FrameNode {
  const screen = auto('Board / Tablet / 768×1024', 'VERTICAL', { gap: 0, fill: 'bg/canvas' }); fixed(screen, 768, 1024); screen.clipsContent = true;
  const header = appHeader(); header.resize(768, 56); screen.appendChild(header);
  const content = auto('Main content', 'VERTICAL', { gap: 20, padding: [24], fill: 'bg/canvas' }); fixed(content, 768, 968);
  content.appendChild(text('Title', '產品開發看板', 'Heading / H2')); content.appendChild(text('Overflow hint', '← 左右滑動查看其他欄位 →', 'Body / Small', 'text/secondary'));
  const columns = auto('Horizontal board overflow', 'HORIZONTAL', { gap: 16 }); ['準備開始', '正在進行', '等待檢視', '已完成'].forEach((name, index) => columns.appendChild(boardColumn(name, `0${index + 2}`, ['flow/ready', 'flow/active', 'flow/review', 'flow/done'][index], index === 0 ? [['建立使用者註冊 API', 'Auth · Backend', 'API']] : []))); content.appendChild(columns);
  const track = auto('Scroll indicator', 'HORIZONTAL', { fill: 'border/strong', radius: 'radius/full' }); fixed(track, 208, 4); const thumb = figma.createRectangle(); thumb.name = 'Scroll thumb'; thumb.resize(88, 4); thumb.cornerRadius = 2; applyFill(thumb, 'bg/dark'); track.appendChild(thumb); content.appendChild(track); screen.appendChild(content); return screen;
}

function operationalStatesScreen(): FrameNode {
  const screen = auto('Board / Operational states / 1440×900', 'VERTICAL', { gap: 24, padding: [40], fill: 'bg/canvas' }); fixed(screen, 1440, 900);
  screen.appendChild(text('Title', 'BOARD / EMPTY · LOADING · ERROR · DELETE', 'Heading / H2'));
  const states = auto('State panels', 'HORIZONTAL', { gap: 20 });
  const empty = instance(localComponent('Empty State'), 'Empty State'); states.appendChild(empty);
  [['Loading', '正在同步看板…\n請保留目前頁面。'], ['Load error', '無法載入看板\n重新整理後再試一次。'], ['Move rejected', '伺服器已回復為\n最新欄位位置。'], ['Delete confirmation', '刪除「建立使用者註冊 API」？\n此動作無法復原。']].forEach(([name, body]) => { const panel = auto(name, 'VERTICAL', { gap: 16, padding: [24], fill: 'bg/surface', radius: 'radius/lg' }); fixed(panel, 280, 220); applyStroke(panel); panel.appendChild(text('Title', name, 'Heading / H3')); panel.appendChild(text('Body', body, 'Body / Medium', 'text/secondary')); if (name === 'Delete confirmation') panel.appendChild(instance(componentVariant('Button', 'Danger'), 'Button')); states.appendChild(panel); });
  screen.appendChild(states); return screen;
}

function deleteConfirmationScreen(): FrameNode {
  const canvas = auto('Delete Card Confirmation / Desktop / 1440×900', 'VERTICAL', { fill: 'bg/canvas' }); fixed(canvas, 1440, 900);
  const background = cardDetailScreen(); background.name = 'Card detail backdrop'; background.opacity = 0.35; canvas.appendChild(background); background.layoutPositioning = 'ABSOLUTE';
  const dialog = auto('Delete confirmation dialog', 'VERTICAL', { gap: 20, padding: [32], fill: 'bg/surface', radius: 'radius/xl' }); fixed(dialog, 480, 300); canvas.appendChild(dialog); dialog.layoutPositioning = 'ABSOLUTE'; dialog.x = 480; dialog.y = 300;
  dialog.appendChild(text('Title', '刪除這張卡片？', 'Heading / H2')); dialog.appendChild(text('Description', '「建立使用者註冊 API」及其活動紀錄將被永久刪除，無法復原。', 'Body / Medium', 'text/secondary'));
  const actions = auto('Actions', 'HORIZONTAL', { gap: 12 }); actions.appendChild(instance(componentVariant('Button', 'Outline'), 'Button')); actions.appendChild(instance(componentVariant('Button', 'Danger'), 'Button')); dialog.appendChild(actions);
  return canvas;
}

// ── v15 · Account / Avatar Settings ─────────────────────────────────────────
// Sources: design/avatar-settings-dialog.svg, avatar-settings-dialog-mobile.svg,
// avatar-settings-dialog-states.svg, account-avatar-entry.svg (design/README.md "Avatar settings contract").

type AvatarSize = 32 | 40 | 64 | 128;
type AvatarViewport = 'Desktop' | 'Mobile';
type AvatarDialogState = 'Crop' | 'IdleWithAvatar' | 'IdleEmpty' | 'Uploading' | 'Error' | 'RateLimited' | 'Removing';

const AVATAR_SIZES: readonly AvatarSize[] = [32, 40, 64, 128];
const AVATAR_STATES_ON_SPEC: readonly AvatarDialogState[] = ['IdleWithAvatar', 'IdleEmpty', 'Uploading', 'Error', 'RateLimited', 'Removing'];

// Sample photo standing in for the user's uploaded image (600 × 420 source).
const AVATAR_PHOTO_BODY = '<defs><linearGradient id="avatar-photo-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E8B8AB"/><stop offset="1" stop-color="#FFF1D8"/></linearGradient></defs>'
  + '<rect width="600" height="420" fill="url(#avatar-photo-sky)"/>'
  + '<circle cx="460" cy="96" r="44" fill="#FFF9F4" fill-opacity=".8"/>'
  + '<path d="M0 300 140 210 250 270 380 190 600 300v120H0z" fill="#6EA99E"/>'
  + '<path d="M0 350 180 290 330 340 470 300 600 350v70H0z" fill="#31665D"/>'
  + '<circle cx="300" cy="182" r="58" fill="#E6B960"/>'
  + '<path d="M200 420c0-120 44-186 100-186s100 66 100 186z" fill="#DF6E51"/>';

const AVATAR_ICONS = {
  close: '<path d="M5 5l14 14M19 5 5 19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2" stroke="currentColor" stroke-width="2"/><circle cx="8.5" cy="9.5" r="1.5" fill="currentColor"/><path d="m21 16-5-5-9 9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  minus: '<path d="M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  plus: '<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  alert: '<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2"/><path d="M12 7.5v5M12 16h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  clock: '<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2"/><path d="M12 7v5l3 2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  spinner: '<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-opacity=".25" stroke-width="2.5"/><path d="M12 3a9 9 0 0 1 9 9" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>',
  settings: '<circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="2"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
};

/** Photo cropped to a viewBox window; the window is the visible part of the 600 × 420 source. */
function avatarPhoto(name: string, viewBox: string, width: number, height: number): FrameNode {
  const node = figma.createNodeFromSvg(`<svg width="${width}" height="${height}" viewBox="${viewBox}" xmlns="http://www.w3.org/2000/svg">${AVATAR_PHOTO_BODY}</svg>`);
  node.name = name;
  node.resize(width, height);
  return node;
}

function avatarInitialStyle(size: AvatarSize): keyof typeof typeScale {
  if (size === 128) return 'Heading / Auth Display';
  if (size === 64) return 'Heading / H2';
  if (size === 40) return 'Heading / H3';
  return 'Label / Medium';
}

function sharedAvatarVariant(size: AvatarSize, content: 'Image' | 'Initial'): ComponentNode {
  const avatar = figma.createComponent();
  avatar.name = `Size=${size}, Content=${content}`;
  avatar.description = `shared/Avatar · size ${size}px · ${size <= 40 ? 'smallUrl ?? mediumUrl' : size === 64 ? 'mediumUrl' : 'largeUrl ?? mediumUrl'} · @error and null fall back to the displayName initial · alt = displayName`;
  avatar.layoutMode = 'HORIZONTAL';
  avatar.primaryAxisAlignItems = 'CENTER';
  avatar.counterAxisAlignItems = 'CENTER';
  fixed(avatar, size, size);
  avatar.cornerRadius = size / 2;
  avatar.clipsContent = true;
  if (content === 'Image') {
    avatar.fills = [];
    // The circle crop maps to the 260 × 260 window centred on the subject.
    avatar.appendChild(avatarPhoto('Avatar image', '170 80 260 260', size, size));
  } else {
    applyFill(avatar, 'flow/active');
    avatar.appendChild(text('Initial', 'J', avatarInitialStyle(size)));
  }
  return avatar;
}

function avatarCropperVariant(viewport: AvatarViewport): ComponentNode {
  const mobile = viewport === 'Mobile';
  const width = mobile ? 326 : 456;
  const height = mobile ? 300 : 320;
  const radius = mobile ? 120 : 130;
  const cx = width / 2;
  const cy = height / 2;
  const cropper = figma.createComponent();
  cropper.name = `Viewport=${viewport}`;
  cropper.description = 'vue-advanced-cropper · CircleStencil · aspectRatio 1 · drag to move, wheel / pinch / slider to zoom · exports 512×512 PNG';
  cropper.resize(width, height);
  cropper.clipsContent = true;
  setRadius(cropper, 'radius/lg');
  cropper.fills = [solid('#182033')];

  const sourceX = 300 - cx;
  const sourceY = 210 - cy;
  const source = avatarPhoto('Source image', `${sourceX} ${sourceY} ${width} ${height}`, width, height);
  cropper.appendChild(source);

  const scrim = figma.createNodeFromSvg(`<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg"><path fill="#182033" fill-opacity=".62" fill-rule="evenodd" d="M0 0h${width}v${height}H0z M${cx} ${cy - radius}a${radius} ${radius} 0 1 0 0.01 0z"/></svg>`);
  scrim.name = 'Outside crop scrim';
  cropper.appendChild(scrim);

  const stencil = figma.createEllipse();
  stencil.name = 'Crop stencil';
  stencil.resize(radius * 2, radius * 2);
  stencil.x = cx - radius;
  stencil.y = cy - radius;
  stencil.fills = [];
  applyStroke(stencil, 'border/default', 2);
  stencil.strokes = [solid(colors['bg/surface'])];
  cropper.appendChild(stencil);

  ([
    ['Top', cx, cy - radius],
    ['Right', cx + radius, cy],
    ['Bottom', cx, cy + radius],
    ['Left', cx - radius, cy],
  ] as const).forEach(([position, x, y]) => {
    const handle = figma.createEllipse();
    handle.name = `Resize handle / ${position}`;
    handle.resize(12, 12);
    handle.x = x - 6;
    handle.y = y - 6;
    applyFill(handle, 'bg/surface');
    cropper.appendChild(handle);
  });
  return cropper;
}

function avatarIconButton(name: string, iconBody: string, size: number): FrameNode {
  const button = auto(name, 'HORIZONTAL', { fill: 'bg/subtle', radius: 'radius/md' });
  fixed(button, size, size);
  button.primaryAxisAlignItems = 'CENTER';
  button.counterAxisAlignItems = 'CENTER';
  button.appendChild(icon(`${name} icon`, iconBody, 18, 'text/primary'));
  return button;
}

function avatarZoomControlVariant(viewport: AvatarViewport): ComponentNode {
  const mobile = viewport === 'Mobile';
  const buttonSize = mobile ? 44 : 40;
  const trackWidth = mobile ? 206 : 344;
  const control = figma.createComponent();
  control.name = `Viewport=${viewport}`;
  control.description = 'Zoom slider (Reka Slider) + −/+ buttons · keyboard and touch accessible alternative to wheel / pinch';
  control.layoutMode = 'HORIZONTAL';
  control.primaryAxisSizingMode = 'AUTO';
  control.counterAxisSizingMode = 'AUTO';
  control.counterAxisAlignItems = 'CENTER';
  control.itemSpacing = 16;
  control.fills = [];
  control.appendChild(avatarIconButton('Zoom out', AVATAR_ICONS.minus, buttonSize));

  const track = figma.createFrame();
  track.name = 'Zoom slider';
  track.resize(trackWidth, 22);
  track.fills = [];
  const rail = figma.createRectangle(); rail.name = 'Track'; rail.resize(trackWidth, 4); rail.y = 9; rail.cornerRadius = 2; applyFill(rail, 'border/default');
  const range = figma.createRectangle(); range.name = 'Range'; range.resize(Math.round(trackWidth * 0.4), 4); range.y = 9; range.cornerRadius = 2; applyFill(range, 'action/primary');
  const thumb = figma.createEllipse(); thumb.name = 'Thumb'; thumb.resize(20, 20); thumb.x = Math.round(trackWidth * 0.4) - 10; thumb.y = 1; applyFill(thumb, 'bg/surface'); applyStroke(thumb, 'action/primary', 2);
  track.appendChild(rail); track.appendChild(range); track.appendChild(thumb);
  control.appendChild(track);

  control.appendChild(avatarIconButton('Zoom in', AVATAR_ICONS.plus, buttonSize));
  return control;
}

function avatarAvatarInstance(size: AvatarSize, content: 'Image' | 'Initial'): InstanceNode | FrameNode {
  return instance(componentVariant('Shared Avatar', `Size=${size}, Content=${content}`), `Avatar ${size}`);
}

function avatarButton(style: 'Primary' | 'Outline', label: string, width: number, height: number, options: { disabled?: boolean; danger?: boolean; muted?: boolean } = {}): InstanceNode | FrameNode {
  const button = instance(componentVariant('Button', style), `${label} button`);
  overrideText(button, 'Label', label);
  fixed(button, width, height);
  if ('primaryAxisAlignItems' in button) {
    button.primaryAxisAlignItems = 'CENTER';
    button.counterAxisAlignItems = 'CENTER';
  }
  const labelNode = (button as any).findOne((node: SceneNode) => node.type === 'TEXT' && node.name === 'Label') as TextNode | null;
  if (options.danger && labelNode) applyFill(labelNode, 'category/coral');
  if (options.muted) {
    applyFill(button as GeometryMixin, 'bg/canvas');
    (button as GeometryMixin).strokes = [];
    if (labelNode) applyFill(labelNode, 'text/secondary');
  }
  if (options.disabled) button.opacity = 0.5;
  return button;
}

function avatarRechooseButton(width?: number, height = 44): FrameNode {
  const button = auto('Rechoose button', 'HORIZONTAL', { gap: 8, padding: [12, 12], radius: 'radius/md' });
  button.counterAxisAlignItems = 'CENTER';
  button.primaryAxisAlignItems = 'CENTER';
  if (width) {
    applyFill(button, 'bg/surface');
    applyStroke(button, 'border/default');
    fixed(button, width, height);
  }
  button.appendChild(icon('Refresh icon', AVATAR_ICONS.refresh, 16, 'text/secondary'));
  button.appendChild(text('Label', '重新選擇', 'Label / Medium', 'text/secondary'));
  return button;
}

function avatarNotice(kind: 'Error' | 'RateLimited', width: number): FrameNode {
  const error = kind === 'Error';
  const notice = auto(error ? 'Error notice' : 'Rate limit notice', 'HORIZONTAL', { gap: 12, padding: [14, 16], fill: error ? 'action/primary-soft' : 'flow/review-soft', radius: 'radius/lg' });
  notice.counterAxisSizingMode = 'AUTO';
  notice.primaryAxisSizingMode = 'FIXED';
  notice.resize(width, notice.height);
  notice.counterAxisSizingMode = 'AUTO';
  const tone = error ? 'category/coral' : 'category/amber';
  notice.appendChild(icon(error ? 'Alert icon' : 'Clock icon', error ? AVATAR_ICONS.alert : AVATAR_ICONS.clock, 18, tone));
  const copy = auto('Notice copy', 'VERTICAL', { gap: 2 });
  copy.appendChild(text('Notice title', error ? '圖片超過 5 MB' : '上傳太頻繁，請稍後再試', 'Label / Medium', tone));
  if (error) copy.appendChild(text('Notice detail', '請選擇較小的圖片後再試一次。', 'Body / Small', tone));
  notice.appendChild(copy);
  return notice;
}

function avatarDivider(width: number): RectangleNode {
  const divider = figma.createRectangle();
  divider.name = 'Divider';
  divider.resize(width, 1);
  applyFill(divider, 'border/default');
  return divider;
}

function avatarFooter(width: number, children: SceneNode[], spaceBetween = false): FrameNode {
  const footer = auto('Dialog footer', 'HORIZONTAL', { gap: 12 });
  fixed(footer, width, 44);
  footer.counterAxisAlignItems = 'CENTER';
  footer.primaryAxisAlignItems = spaceBetween ? 'SPACE_BETWEEN' : 'MAX';
  children.forEach((child) => footer.appendChild(child));
  return footer;
}

function avatarCropperWithOverlay(): FrameNode {
  const wrapper = figma.createFrame();
  wrapper.name = 'Cropper / Uploading';
  wrapper.resize(456, 320);
  wrapper.fills = [];
  wrapper.clipsContent = true;
  wrapper.cornerRadius = radii['radius/lg'];
  wrapper.appendChild(instance(componentVariant('Avatar Cropper', 'Viewport=Desktop'), 'Avatar cropper'));
  const veil = figma.createRectangle();
  veil.name = 'Uploading veil';
  veil.resize(456, 320);
  applyFill(veil, 'bg/surface');
  veil.opacity = 0.55;
  wrapper.appendChild(veil);
  const spinner = icon('Uploading spinner', AVATAR_ICONS.spinner, 32, 'text/primary');
  spinner.x = 212;
  spinner.y = 144;
  wrapper.appendChild(spinner);
  return wrapper;
}

function avatarSettingsDialogVariant(viewport: AvatarViewport, state: AvatarDialogState): ComponentNode {
  const mobile = viewport === 'Mobile';
  const width = mobile ? 358 : 520;
  const padding = mobile ? 16 : 32;
  const contentWidth = width - padding * 2;
  const dialog = figma.createComponent();
  dialog.name = `Viewport=${viewport}, State=${state}`;
  dialog.description = 'account/AvatarSettingsDialog · shadcn-vue/DialogContent · errors map ApiCode → copy: 6002 >5 MB, 6003 type, 6001 unreadable/too large, 6005 storage; 429/6004 counts down data.retryAfterSeconds';
  dialog.layoutMode = 'VERTICAL';
  dialog.primaryAxisSizingMode = 'AUTO';
  dialog.counterAxisSizingMode = 'FIXED';
  dialog.itemSpacing = 20;
  dialog.resize(width, 400);
  // resize() switches Auto Layout sizing to FIXED; restore Hug so content is not clipped.
  dialog.primaryAxisSizingMode = 'AUTO';
  setPadding(dialog, mobile ? 16 : 24, padding, mobile ? 16 : 24, padding);
  applyFill(dialog, 'bg/surface');
  setRadius(dialog, 'radius/xl');
  dialog.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#111827'), a: 0.2 }, offset: { x: 0, y: 16 }, radius: 24, spread: 0, visible: true, blendMode: 'NORMAL' }];

  const titleRow = auto('Title row', 'HORIZONTAL');
  fixed(titleRow, contentWidth, 40);
  titleRow.primaryAxisAlignItems = 'SPACE_BETWEEN';
  titleRow.counterAxisAlignItems = 'CENTER';
  titleRow.appendChild(text('Title', '更換頭像', 'Heading / H2'));
  titleRow.appendChild(avatarIconButton('Close button', AVATAR_ICONS.close, 40));
  dialog.appendChild(titleRow);

  const hint = 'JPG、PNG、WebP，5 MB 以內';
  const actionHeight = mobile ? 48 : 44;

  if (state === 'IdleWithAvatar' || state === 'IdleEmpty' || state === 'Removing') {
    const preview = auto('Current avatar', 'VERTICAL', { gap: 16 });
    fixed(preview, contentWidth, 172);
    preview.primaryAxisAlignItems = 'CENTER';
    preview.counterAxisAlignItems = 'CENTER';
    const avatar = avatarAvatarInstance(128, state === 'IdleEmpty' ? 'Initial' : 'Image');
    if (state === 'Removing') avatar.opacity = 0.5;
    preview.appendChild(avatar);
    preview.appendChild(text('Format hint', hint, 'Body / Small', 'text/secondary'));
    dialog.appendChild(preview);
    dialog.appendChild(avatarButton('Primary', state === 'IdleEmpty' ? '選擇圖片' : '選擇新圖片', contentWidth, actionHeight, { disabled: state === 'Removing' }));
    if (state !== 'IdleEmpty') dialog.appendChild(avatarButton('Outline', state === 'Removing' ? '移除中…' : '移除頭像', contentWidth, actionHeight, { danger: true }));
    return dialog;
  }

  if (state === 'Error') {
    dialog.appendChild(avatarNotice('Error', contentWidth));
    dialog.appendChild(avatarDivider(contentWidth));
    dialog.appendChild(avatarFooter(contentWidth, [
      avatarButton('Outline', '取消', 96, 44),
      avatarButton('Primary', '重新選擇', 120, 44),
    ]));
    return dialog;
  }

  if (state === 'RateLimited') dialog.appendChild(avatarNotice('RateLimited', contentWidth));
  else {
    const description = text('Description', mobile ? '拖曳調整位置，雙指或滑桿縮放。' : '拖曳圖片調整位置，用滑桿或滾輪縮放，圓形範圍內就是頭像。', 'Body / Medium', 'text/secondary');
    description.textAutoResize = 'HEIGHT';
    description.resize(contentWidth, 22);
    dialog.appendChild(description);
  }

  dialog.appendChild(state === 'Uploading' ? avatarCropperWithOverlay() : instance(componentVariant('Avatar Cropper', `Viewport=${viewport}`), 'Avatar cropper'));

  if (state === 'Crop') {
    dialog.appendChild(instance(componentVariant('Avatar Zoom Control', `Viewport=${viewport}`), 'Zoom control'));
    const preview = auto('Size preview', 'HORIZONTAL', { gap: 16 });
    preview.counterAxisAlignItems = 'CENTER';
    if (!mobile) preview.appendChild(text('Preview label', '實際顯示', 'Body / Small', 'text/secondary'));
    preview.appendChild(avatarAvatarInstance(64, 'Image'));
    preview.appendChild(avatarAvatarInstance(32, 'Image'));
    const copy = auto('Preview copy', 'VERTICAL', { gap: 2 });
    if (mobile) copy.appendChild(text('Preview label', '實際顯示', 'Body / Small', 'text/secondary'));
    copy.appendChild(text('Format hint', hint, 'Body / Small', 'text/secondary'));
    preview.appendChild(copy);
    dialog.appendChild(preview);
  }

  dialog.appendChild(avatarDivider(contentWidth));

  if (mobile) {
    const secondary = auto('Secondary actions', 'HORIZONTAL', { gap: 12 });
    secondary.appendChild(avatarRechooseButton((contentWidth - 12) / 2, 48));
    secondary.appendChild(avatarButton('Outline', '取消', (contentWidth - 12) / 2, 48));
    dialog.appendChild(secondary);
    dialog.appendChild(avatarButton('Primary', '上傳', contentWidth, 48));
    return dialog;
  }

  if (state === 'Crop') {
    const group = auto('Primary actions', 'HORIZONTAL', { gap: 12 });
    group.appendChild(avatarButton('Outline', '取消', 96, 44));
    group.appendChild(avatarButton('Primary', '上傳', 110, 44));
    dialog.appendChild(avatarFooter(contentWidth, [avatarRechooseButton(), group], true));
  } else if (state === 'Uploading') {
    dialog.appendChild(avatarFooter(contentWidth, [
      avatarButton('Outline', '取消', 96, 44, { disabled: true }),
      avatarButton('Primary', '上傳中…', 144, 44, { disabled: true }),
    ]));
  } else {
    dialog.appendChild(avatarFooter(contentWidth, [
      avatarButton('Outline', '取消', 96, 44),
      avatarButton('Primary', '42 秒後可上傳', 144, 44, { muted: true }),
    ]));
  }
  return dialog;
}

function userMenuItem(label: string, iconBody: string, colorName: string, highlighted = false): FrameNode {
  const item = auto(`Menu item / ${label}`, 'HORIZONTAL', { gap: 12, padding: [10, 12], radius: 'radius/sm' });
  fixed(item, 276, 40);
  item.counterAxisAlignItems = 'CENTER';
  if (highlighted) applyFill(item, 'bg/subtle');
  item.appendChild(icon(`${label} icon`, iconBody, 16, colorName));
  item.appendChild(text('Label', label, 'Body / Medium', colorName));
  return item;
}

function userMenuComponent(): ComponentNode {
  const menu = figma.createComponent();
  menu.name = 'User Menu';
  menu.description = 'account/UserMenu · shadcn-vue/DropdownMenuContent w-72 · "更換頭像" opens AvatarSettingsDialog; focus returns to the header avatar on close';
  menu.layoutMode = 'VERTICAL';
  menu.primaryAxisSizingMode = 'AUTO';
  menu.counterAxisSizingMode = 'FIXED';
  menu.counterAxisAlignItems = 'CENTER';
  menu.itemSpacing = 4;
  menu.resize(288, 240);
  menu.primaryAxisSizingMode = 'AUTO';
  setPadding(menu, 6);
  applyFill(menu, 'bg/surface');
  applyStroke(menu, 'border/default');
  setRadius(menu, 'radius/lg');
  menu.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#29324A'), a: 0.14 }, offset: { x: 0, y: 10 }, radius: 32, spread: 0, visible: true, blendMode: 'NORMAL' }];

  const label = auto('Menu label', 'HORIZONTAL', { gap: 12, padding: [8, 6] });
  fixed(label, 276, 56);
  label.counterAxisAlignItems = 'CENTER';
  label.appendChild(avatarAvatarInstance(40, 'Image'));
  const identity = auto('Identity', 'VERTICAL', { gap: 2 });
  identity.appendChild(text('Display name', 'Jeffery', 'Label / Medium'));
  identity.appendChild(text('Email', '111@111.com', 'Body / Small', 'text/secondary'));
  label.appendChild(identity);
  menu.appendChild(label);
  menu.appendChild(avatarDivider(276));
  menu.appendChild(userMenuItem('更換頭像', AVATAR_ICONS.image, 'text/primary', true));
  menu.appendChild(userMenuItem('帳號設定', AVATAR_ICONS.settings, 'text/on-dark-muted'));
  menu.appendChild(avatarDivider(276));
  menu.appendChild(userMenuItem('登出', AVATAR_ICONS.logout, 'feedback/danger'));
  return menu;
}

function createAvatarSettingsComponents(root: FrameNode): void {
  const section = auto('Avatar Settings components', 'VERTICAL', { gap: 24 });
  tag(section, 'avatar-settings-components');
  section.appendChild(text('Section title', 'Account / Avatar Settings', 'Heading / H2'));

  const avatarRow = auto('Shared Avatar', 'HORIZONTAL', { gap: 24 });
  section.appendChild(avatarRow);
  componentSets['Shared Avatar'] = componentSet(
    'Shared Avatar',
    AVATAR_SIZES.flatMap((size) => (['Image', 'Initial'] as const).map((content) => sharedAvatarVariant(size, content))),
    avatarRow,
  );

  const cropperRow = auto('Avatar Cropper', 'HORIZONTAL', { gap: 24 });
  section.appendChild(cropperRow);
  componentSets['Avatar Cropper'] = componentSet('Avatar Cropper', (['Desktop', 'Mobile'] as const).map(avatarCropperVariant), cropperRow);

  const zoomRow = auto('Avatar Zoom Control', 'HORIZONTAL', { gap: 24 });
  section.appendChild(zoomRow);
  componentSets['Avatar Zoom Control'] = componentSet('Avatar Zoom Control', (['Desktop', 'Mobile'] as const).map(avatarZoomControlVariant), zoomRow);

  const dialogRow = auto('Avatar Settings Dialog', 'HORIZONTAL', { gap: 24 });
  section.appendChild(dialogRow);
  const desktopStates: AvatarDialogState[] = ['Crop', ...AVATAR_STATES_ON_SPEC];
  componentSets['Avatar Settings Dialog'] = componentSet(
    'Avatar Settings Dialog',
    [
      ...desktopStates.map((state) => avatarSettingsDialogVariant('Desktop', state)),
      avatarSettingsDialogVariant('Mobile', 'Crop'),
    ],
    dialogRow,
  );

  const menuRow = auto('User Menu row', 'HORIZONTAL', { gap: 24 });
  section.appendChild(menuRow);
  const menu = userMenuComponent();
  tag(menu, 'component');
  standaloneComponents[menu.name] = menu;
  menuRow.appendChild(menu);

  root.appendChild(section);
}

function avatarSettingsDialogScreen(mobile = false): FrameNode {
  const width = mobile ? 390 : 1440;
  const height = mobile ? 844 : 900;
  const screen = auto(`Avatar Settings / ${mobile ? 'Mobile / 390×844' : 'Desktop / 1440×900'}`, 'VERTICAL', { fill: 'bg/canvas' });
  fixed(screen, width, height);
  screen.clipsContent = true;

  const background = mobile ? workspaceProjectOverviewMobileScreen() : workspaceProjectOverviewDesktopScreen();
  background.name = 'Workspace backdrop';
  screen.appendChild(background);
  background.layoutPositioning = 'ABSOLUTE';
  background.x = 0;
  background.y = 0;

  const scrim = auto('Dialog scrim', 'VERTICAL', { fill: 'bg/dark' });
  fixed(scrim, width, height);
  scrim.opacity = 0.58;
  screen.appendChild(scrim);
  scrim.layoutPositioning = 'ABSOLUTE';
  scrim.x = 0;
  scrim.y = 0;

  const dialog = instance(componentVariant('Avatar Settings Dialog', `Viewport=${mobile ? 'Mobile' : 'Desktop'}, State=Crop`), 'Avatar settings dialog');
  screen.appendChild(dialog);
  dialog.layoutPositioning = 'ABSOLUTE';
  dialog.x = mobile ? 16 : (width - dialog.width) / 2;
  dialog.y = Math.max(16, Math.round((height - dialog.height) / 2));
  return screen;
}

function avatarSettingsStatesScreen(): FrameNode {
  const notes: Record<AvatarDialogState, string> = {
    Crop: '',
    IdleWithAvatar: '預覽使用 largeUrl ?? mediumUrl',
    IdleEmpty: '沒有頭像時顯示名稱首字，不提供「移除頭像」',
    Uploading: '鎖定關閉、重新選擇與上傳，避免重複送出',
    Error: '保留 Dialog；文案依 ApiCode：6002 超過 5 MB／6003 格式不支援／6001 無法讀取或尺寸超限／6005 暫時無法上傳',
    RateLimited: '倒數來自 data.retryAfterSeconds；歸零後恢復「上傳」',
    Removing: '成功後 avatar 設為 null，切換為 IdleEmpty',
  };
  const screen = auto('Avatar Settings / States', 'VERTICAL', { gap: 24, padding: [40], fill: 'bg/canvas' });
  screen.counterAxisSizingMode = 'FIXED';
  screen.resize(1440, screen.height);
  screen.primaryAxisSizingMode = 'AUTO';
  screen.appendChild(text('Title', 'ACCOUNT / AVATAR SETTINGS DIALOG / STATES', 'Heading / H2'));
  screen.appendChild(text('Description', '由 UserMenu「更換頭像」開啟；成功上傳後關閉 Dialog，以 Toast「頭像已更新」回饋。', 'Body / Medium', 'text/secondary'));
  const rows = auto('Avatar settings states', 'VERTICAL', { gap: 40 });
  for (let index = 0; index < AVATAR_STATES_ON_SPEC.length; index += 2) {
    const row = auto(`State row ${index / 2 + 1}`, 'HORIZONTAL', { gap: 40 });
    AVATAR_STATES_ON_SPEC.slice(index, index + 2).forEach((state) => {
      const panel = auto(`State / ${state}`, 'VERTICAL', { gap: 12 });
      panel.appendChild(text('State label', state, 'Heading / H3'));
      panel.appendChild(instance(componentVariant('Avatar Settings Dialog', `Viewport=Desktop, State=${state}`), `Avatar settings ${state}`));
      const note = text('State note', notes[state], 'Body / Small', 'text/secondary');
      note.textAutoResize = 'HEIGHT';
      note.resize(520, 18);
      panel.appendChild(note);
      row.appendChild(panel);
    });
    rows.appendChild(row);
  }
  screen.appendChild(rows);
  return screen;
}

function accountAvatarEntryScreen(): FrameNode {
  const screen = auto('Account / Avatar Entry & Shared Avatar / 1440×900', 'VERTICAL', { gap: 24, padding: [40], fill: 'bg/canvas' });
  fixed(screen, 1440, 900);
  screen.appendChild(text('Title', 'ACCOUNT / AVATAR ENTRY & SHARED AVATAR', 'Heading / H2'));
  screen.appendChild(text('Description', 'Header 的 Avatar 開啟 UserMenu；「更換頭像」開啟 AvatarSettingsDialog。共用 Avatar 統一處理圖片與首字 fallback。', 'Body / Medium', 'text/secondary'));

  const columns = auto('Spec columns', 'HORIZONTAL', { gap: 80 });

  const entry = auto('UserMenu entry', 'VERTICAL', { gap: 12 });
  entry.counterAxisAlignItems = 'MAX';
  const header = auto('Header strip', 'HORIZONTAL', { gap: 16, padding: [12, 24], fill: 'bg/dark', radius: 'radius/xl' });
  fixed(header, 640, 64);
  header.primaryAxisAlignItems = 'MAX';
  header.counterAxisAlignItems = 'CENTER';
  header.appendChild(avatarIconButton('Create button', AVATAR_ICONS.plus, 40));
  header.appendChild(avatarAvatarInstance(32, 'Image'));
  entry.appendChild(header);
  entry.appendChild(instance(localComponent('User Menu'), 'User Menu'));
  const rules = auto('Entry rules', 'VERTICAL', { gap: 6 });
  [
    '• Header Trigger 使用共用 Avatar 32px；有頭像顯示圖片，沒有顯示首字。',
    '• Menu 標頭使用 40px Avatar，與名稱、Email 同列。',
    '• 「更換頭像」位於 disabled 的「帳號設定」上方。',
    '• 選取後關閉 Menu 再開啟 Dialog；關閉時焦點回到 Header Avatar。',
  ].forEach((line, index) => rules.appendChild(text(`Rule ${index + 1}`, line, 'Body / Medium')));
  entry.appendChild(rules);
  stretch(rules);
  columns.appendChild(entry);

  const table = auto('Shared Avatar variants', 'VERTICAL', { gap: 16, padding: [24], fill: 'bg/surface', radius: 'radius/xl' });
  table.appendChild(text('Table title', 'shared/Avatar · size prop 以像素命名（32 / 40 / 64 / 128）', 'Heading / H3'));
  const urls: Record<AvatarSize, string> = { 32: 'smallUrl ?? mediumUrl', 40: 'smallUrl ?? mediumUrl', 64: 'mediumUrl', 128: 'largeUrl ?? mediumUrl' };
  const usage: Record<AvatarSize, string> = { 32: 'Header、成員清單', 40: 'UserMenu 標頭', 64: '候選人、通知詳情', 128: '頭像設定預覽' };
  AVATAR_SIZES.forEach((size) => {
    const row = auto(`Size row / ${size}`, 'HORIZONTAL', { gap: 24 });
    row.counterAxisAlignItems = 'CENTER';
    const label = auto('Size label', 'VERTICAL', { gap: 2 });
    fixed(label, 140, 44);
    label.appendChild(text('Size', `${size} px`, 'Heading / H3'));
    label.appendChild(text('Usage', usage[size], 'Body / Small', 'text/tertiary'));
    row.appendChild(label);
    row.appendChild(avatarAvatarInstance(size, 'Image'));
    row.appendChild(avatarAvatarInstance(size, 'Initial'));
    row.appendChild(text('URL rule', urls[size], 'Body / Small', 'text/secondary'));
    table.appendChild(row);
  });
  table.appendChild(text('Fallback rule', '圖片載入失敗（@error）或 avatar 為 null 時顯示 displayName 首字；alt 使用 displayName；網址只含 uploadId，不含 userId。', 'Body / Small', 'text/secondary'));
  columns.appendChild(table);

  screen.appendChild(columns);
  return screen;
}

function avatarSettingsScreenFactories(): Array<() => FrameNode> {
  return [() => avatarSettingsDialogScreen(false), () => avatarSettingsDialogScreen(true), avatarSettingsStatesScreen, accountAvatarEntryScreen];
}

function avatarSettingsSection(): FrameNode {
  const section = auto('Section / Account / Avatar Settings', 'VERTICAL', { gap: 24 });
  tag(section, 'avatar-settings-screens');
  section.appendChild(text('Section title', 'Account / Avatar Settings', 'Heading / H2'));
  const row = auto('Screens / Account / Avatar Settings', 'HORIZONTAL', { gap: 48 });
  avatarSettingsScreenFactories().forEach((create) => {
    const screen = create();
    tag(screen, 'screen');
    row.appendChild(screen);
  });
  section.appendChild(row);
  return section;
}

async function generateAvatarSettingsOnly(): Promise<FrameNode> {
  const screensRoot = await existingGeneratedRoot('03 · Screens', 'Flowboard Screens');
  const componentsRoot = await existingGeneratedRoot('02 · Components', 'Flowboard Components');
  if (!screensRoot || !componentsRoot) throw new Error('Existing Flowboard Screens and Components are required; run Generate All first.');
  await buildFoundations();
  await hydrateComponentCache();
  if (!componentSets.Button || !componentSets['Project Card']) throw new Error('Button and Project Card components are required; run Generate All first.');

  await figma.setCurrentPageAsync(screensRoot.parent as PageNode);
  screensRoot.children.find((child) => child.getPluginData(PLUGIN_KEY) === 'avatar-settings-screens')?.remove();
  await figma.setCurrentPageAsync(componentsRoot.parent as PageNode);
  componentsRoot.children.find((child) => child.getPluginData(PLUGIN_KEY) === 'avatar-settings-components')?.remove();
  createAvatarSettingsComponents(componentsRoot);

  await figma.setCurrentPageAsync(screensRoot.parent as PageNode);
  const anchorIndex = screensRoot.children.findIndex((child) => child.getPluginData(PLUGIN_KEY) === 'email-verification-screens');
  screensRoot.insertChild(anchorIndex < 0 ? screensRoot.children.length : anchorIndex + 1, avatarSettingsSection());
  return screensRoot;
}

// ── v16 · Board / Phase A Cards ─────────────────────────────────────────────
// Sources: design/card-create-dialog-phase-a.svg, card-detail-dialog-phase-a.svg,
// card-states-phase-a.svg (docs/features/board.md §2 phase A: title + description only).

type CardFieldKind = 'Title' | 'Description';
type CardFieldState = 'Default' | 'Focused' | 'Error';
type CardDialogMode = 'Create' | 'Detail';
type CardDialogState = 'Default' | 'TitleError' | 'Conflict' | 'ReadOnly';

const CARD_DIALOG_VARIANTS: ReadonlyArray<[CardDialogMode, CardDialogState]> = [
  ['Create', 'Default'],
  ['Create', 'TitleError'],
  ['Detail', 'Default'],
  ['Detail', 'Conflict'],
  ['Detail', 'ReadOnly'],
];

const CARD_ICONS = {
  close: AVATAR_ICONS.close,
  plus: AVATAR_ICONS.plus,
  alert: AVATAR_ICONS.alert,
  archive: '<rect x="3" y="4" width="18" height="5" rx="1" stroke="currentColor" stroke-width="2"/><path d="M5 9v10h14V9M10 13h4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="2"/>',
};

/** Fixed width with Hug height; resize() would otherwise lock both axes. */
function hugHeight(node: FrameNode | ComponentNode, width: number): void {
  node.resize(width, Math.max(node.height, 1));
  node.counterAxisSizingMode = node.layoutMode === 'VERTICAL' ? 'FIXED' : 'AUTO';
  node.primaryAxisSizingMode = node.layoutMode === 'VERTICAL' ? 'AUTO' : 'FIXED';
}

function wrappedText(name: string, content: string, width: number, style: keyof typeof typeScale = 'Body / Medium', colorName = 'text/primary'): TextNode {
  const node = text(name, content, style, colorName);
  node.textAutoResize = 'HEIGHT';
  node.resize(width, node.height);
  return node;
}

function cardFieldVariant(kind: CardFieldKind, state: CardFieldState): ComponentNode {
  const width = 536;
  const field = figma.createComponent();
  field.name = `Kind=${kind}, State=${state}`;
  field.description = kind === 'Title'
    ? 'board/CardTitleField · required · trim 後 1–200 字；有送時不可為空'
    : 'board/CardDescriptionField · optional · 最多 5000 字；空字串代表清空（存成 null）';
  field.layoutMode = 'VERTICAL';
  field.itemSpacing = 8;
  field.fills = [];
  hugHeight(field, width);

  const label = auto('Label row', 'HORIZONTAL', { gap: 8 });
  label.appendChild(text('Label', kind === 'Title' ? '卡片標題' : '描述', 'Label / Medium'));
  label.appendChild(kind === 'Title' ? text('Required mark', '＊', 'Label / Medium', 'action/primary-hover') : text('Hint', '選填', 'Body / Small', 'text/secondary'));
  field.appendChild(label);

  const control = auto(kind === 'Title' ? 'Input control' : 'Textarea control', 'VERTICAL', { padding: [14, 16], fill: 'bg/surface', radius: 'radius/md' });
  fixed(control, width, kind === 'Title' ? 52 : 144);
  stretch(control);
  const strokeColor = state === 'Focused' ? 'action/primary' : state === 'Error' ? 'action/primary-hover' : 'border/strong';
  applyStroke(control, strokeColor, state === 'Default' ? 1 : 2);
  const placeholder = kind === 'Title' ? '例如：建立使用者註冊 API' : '補充背景、驗收條件或相關連結';
  const value = state === 'Error' ? '' : kind === 'Title' ? '建立使用者註冊 API' : placeholder;
  const valueNode = text('Value', value || placeholder, 'Body / Medium', state === 'Error' || (kind === 'Description' && state === 'Default') ? 'text/tertiary' : 'text/primary');
  if (kind === 'Description') {
    valueNode.textAutoResize = 'HEIGHT';
    valueNode.resize(width - 32, valueNode.height);
  }
  appendStretched(control, valueNode);
  field.appendChild(control);

  const meta = auto('Meta row', 'HORIZONTAL', { gap: 12 });
  meta.counterAxisAlignItems = 'CENTER';
  meta.primaryAxisAlignItems = 'SPACE_BETWEEN';
  hugHeight(meta, width);
  stretch(meta);
  const helper = state === 'Error'
    ? text('Helper', '卡片標題不可為空', 'Body / Small', 'action/primary-hover')
    : text('Helper', kind === 'Title' ? '請用一句可執行、方便團隊理解的工作名稱。' : '', 'Body / Small', 'text/secondary');
  meta.appendChild(helper);
  meta.appendChild(text('Counter', kind === 'Title' ? (state === 'Error' ? '0 / 200' : '11 / 200') : '0 / 5000', 'Label / Small', 'text/secondary'));
  field.appendChild(meta);
  return field;
}

function cardDialogButton(style: 'Primary' | 'Outline', label: string, width: number, disabled = false): InstanceNode | FrameNode {
  return avatarButton(style, label, width, 48, disabled ? { muted: true } : {});
}

function archiveCardButton(): FrameNode {
  const button = auto('Archive card button', 'HORIZONTAL', { gap: 8, padding: [12, 16], fill: 'action/primary-soft', radius: 'radius/md' });
  button.counterAxisAlignItems = 'CENTER';
  button.appendChild(icon('Archive icon', CARD_ICONS.archive, 18, 'category/coral'));
  button.appendChild(text('Label', '封存卡片', 'Label / Medium', 'category/coral'));
  return button;
}

function cardConflictNotice(width: number): FrameNode {
  const notice = auto('Version conflict notice', 'HORIZONTAL', { gap: 12, padding: [16, 16], fill: 'flow/review-soft', radius: 'radius/md' });
  applyStroke(notice, 'flow/review');
  notice.counterAxisAlignItems = 'CENTER';
  hugHeight(notice, width);
  notice.appendChild(icon('Alert icon', CARD_ICONS.alert, 20, 'category/amber'));
  const copy = auto('Notice copy', 'VERTICAL', { gap: 4 });
  copy.layoutGrow = 1;
  copy.appendChild(text('Notice title', '這張卡片已被其他成員修改', 'Label / Medium', 'category/amber'));
  copy.appendChild(text('Notice detail', '你這次的修改沒有儲存。重新載入後會顯示最新內容。', 'Body / Small', 'category/amber'));
  notice.appendChild(copy);
  const reload = auto('Reload button', 'HORIZONTAL', { padding: [12, 20], fill: 'bg/surface', radius: 'radius/md' });
  applyStroke(reload, 'flow/review');
  reload.appendChild(text('Label', '重新載入', 'Label / Medium', 'category/amber'));
  notice.appendChild(reload);
  return notice;
}

function viewerBadge(): FrameNode {
  const badge = auto('Viewer badge', 'HORIZONTAL', { gap: 8, padding: [6, 14], fill: 'category/slate-soft', radius: 'radius/full' });
  badge.counterAxisAlignItems = 'CENTER';
  badge.appendChild(icon('Eye icon', CARD_ICONS.eye, 18, 'category/slate'));
  badge.appendChild(text('Label', '檢視者 · 只能查看', 'Label / Small', 'category/slate'));
  return badge;
}

function cardField(kind: CardFieldKind, state: CardFieldState, options: { value?: string; counter?: string; hint?: string; controlHeight?: number } = {}): InstanceNode | FrameNode {
  const { value, counter, hint, controlHeight } = options;
  const field = instance(componentVariant('Card Form Field', `Kind=${kind}, State=${state}`), `${kind} field`);
  if (value !== undefined) {
    overrideText(field, 'Value', value);
    const valueNode = (field as any).findOne((node: SceneNode) => node.type === 'TEXT' && node.name === 'Value') as TextNode | null;
    if (valueNode) applyFill(valueNode, 'text/primary');
  }
  if (counter) overrideText(field, 'Counter', counter);
  if (hint) overrideText(field, 'Hint', hint);
  if (controlHeight) {
    const control = (field as any).findOne((node: SceneNode) => node.name === 'Textarea control') as FrameNode | null;
    if (control) control.resize(control.width, controlHeight);
  }
  return field;
}

/** Append to a vertical Auto Layout parent, then fill its width (layoutAlign only applies after append). */
function appendStretched(parent: FrameNode | ComponentNode, child: SceneNode): void {
  parent.appendChild(child);
  stretch(child);
}

function cardDialogVariant(mode: CardDialogMode, state: CardDialogState): ComponentNode {
  const create = mode === 'Create';
  const width = create ? 600 : 680;
  const contentWidth = width - 64;
  const dialog = figma.createComponent();
  dialog.name = `Mode=${mode}, State=${state}`;
  dialog.description = create
    ? 'board/CreateCardDialog · POST /board/addCard · 新增在欄位最下面；成功後以回應的 card 更新畫面，不重新載入看板'
    : 'board/CardDetailDialog · PATCH /board/updateCard、/board/archiveCard 帶 expectedVersion；409／7001 顯示衝突並停用儲存，VIEWER 唯讀';
  dialog.layoutMode = 'VERTICAL';
  dialog.itemSpacing = 0;
  hugHeight(dialog, width);
  applyFill(dialog, 'bg/surface');
  setRadius(dialog, 'radius/xl');
  dialog.clipsContent = true;
  dialog.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#111827'), a: 0.24 }, offset: { x: 0, y: 16 }, radius: 24, spread: 0, visible: true, blendMode: 'NORMAL' }];

  const header = auto('Dialog header', 'HORIZONTAL', { padding: [32, 32, 20, 32] });
  header.primaryAxisAlignItems = 'SPACE_BETWEEN';
  header.counterAxisAlignItems = 'MIN';
  hugHeight(header, width);
  const titleCopy = auto('Title copy', 'VERTICAL', { gap: 4 });
  titleCopy.appendChild(text('Eyebrow', create ? '卡片' : '卡片 · 位於「正在進行」', 'Label / Small', 'text/secondary'));
  titleCopy.appendChild(text('Title', create ? '新增卡片' : '卡片詳情', 'Heading / H2'));
  header.appendChild(titleCopy);
  if (state !== 'Conflict') header.appendChild(avatarIconButton('Close button', CARD_ICONS.close, 44));
  dialog.appendChild(header);
  dialog.appendChild(avatarDivider(width));

  const body = auto('Dialog body', 'VERTICAL', { gap: 20, padding: [24, 32] });
  hugHeight(body, width);

  if (create) {
    const rail = auto('Target column', 'HORIZONTAL', { gap: 12, padding: [10, 12], fill: 'bg/subtle', radius: 'radius/md' });
    applyStroke(rail, 'border/default');
    rail.counterAxisAlignItems = 'CENTER';
    hugHeight(rail, contentWidth);
    const accent = figma.createRectangle(); accent.name = 'Column accent'; accent.resize(4, 32); accent.cornerRadius = 2; applyFill(accent, 'flow/ready');
    rail.appendChild(accent);
    const railCopy = auto('Column copy', 'VERTICAL', { gap: 2 });
    railCopy.layoutGrow = 1;
    railCopy.appendChild(text('Label', '新增至', 'Body / Small', 'text/secondary'));
    railCopy.appendChild(text('Column', '準備開始', 'Label / Medium'));
    rail.appendChild(railCopy);
    rail.appendChild(text('Position', '新增在欄位最下面', 'Body / Small', 'text/secondary'));
    body.appendChild(rail);
    appendStretched(body, cardField('Title', state === 'TitleError' ? 'Error' : 'Focused'));
    appendStretched(body, state === 'TitleError'
      ? cardField('Description', 'Default', { value: '完成註冊 API 與 DTO 驗證。', counter: '15 / 5000', controlHeight: 88 })
      : cardField('Description', 'Default'));
  } else if (state === 'ReadOnly') {
    body.appendChild(viewerBadge());
    body.appendChild(wrappedText('Card title', 'Session Cookie 驗證流程', contentWidth, 'Heading / Auth Card'));
    const description = auto('Description', 'VERTICAL', { gap: 8 });
    description.appendChild(text('Label', '描述', 'Label / Medium'));
    description.appendChild(wrappedText('Value', '使用隨機 session id 作為 Cookie 值；Redis 保存雜湊後的 key。完成後由 Socket handshake middleware 驗證登入狀態。', contentWidth));
    body.appendChild(description);
    body.appendChild(text('Card meta', '建立於 2026/11/03 10:42　·　最後更新 2026/11/03 11:05', 'Body / Small', 'text/secondary'));
  } else {
    if (state === 'Conflict') body.appendChild(cardConflictNotice(contentWidth));
    appendStretched(body, cardField('Title', state === 'Conflict' ? 'Default' : 'Focused', {
      value: state === 'Conflict' ? 'Session Cookie 驗證流程（我的修改）' : 'Session Cookie 驗證流程',
      counter: '19 / 200',
    }));
    if (state !== 'Conflict') {
      appendStretched(body, cardField('Description', 'Default', {
        value: '使用隨機 session id 作為 Cookie 值；Redis 保存雜湊後的 key。\n完成後由 Socket handshake middleware 驗證登入狀態。',
        counter: '62 / 5000',
        hint: '選填，清空即移除描述',
        controlHeight: 200,
      }));
      body.appendChild(text('Card meta', '建立於 2026/11/03 10:42　·　最後更新 2026/11/03 11:05', 'Body / Small', 'text/secondary'));
    }
  }
  dialog.appendChild(body);
  dialog.appendChild(avatarDivider(width));

  const footerWrap = auto('Footer wrap', 'VERTICAL', { padding: [24, 32, 32, 32] });
  hugHeight(footerWrap, width);
  let footer: FrameNode;
  if (create) {
    const hint = text('Footer hint', '建立後可在卡片詳情中修改。', 'Body / Small', 'text/secondary');
    const buttons = auto('Buttons', 'HORIZONTAL', { gap: 12 });
    buttons.appendChild(cardDialogButton('Outline', '取消', 96));
    buttons.appendChild(cardDialogButton('Primary', '建立', 108));
    footer = avatarFooter(contentWidth, [hint, buttons], true);
  } else if (state === 'ReadOnly') {
    footer = avatarFooter(contentWidth, [cardDialogButton('Outline', '關閉', 96)]);
  } else {
    const buttons = auto('Buttons', 'HORIZONTAL', { gap: 12 });
    buttons.appendChild(cardDialogButton('Outline', '取消', 96));
    // After a 409 the stale version must not be resent, so Save stays disabled until reload.
    buttons.appendChild(cardDialogButton('Primary', '儲存', 108, state === 'Conflict'));
    footer = state === 'Conflict' ? avatarFooter(contentWidth, [buttons]) : avatarFooter(contentWidth, [archiveCardButton(), buttons], true);
  }
  footer.resize(contentWidth, 48);
  footerWrap.appendChild(footer);
  dialog.appendChild(footerWrap);
  return dialog;
}

function archiveCardConfirmComponent(): ComponentNode {
  const confirm = figma.createComponent();
  confirm.name = 'Archive Card Confirm';
  confirm.description = 'board/ArchiveCardConfirm · shadcn-vue/AlertDialog · 封存目前無法還原；封存中按鈕顯示「封存中…」並停用';
  confirm.layoutMode = 'VERTICAL';
  confirm.itemSpacing = 16;
  setPadding(confirm, 28);
  hugHeight(confirm, 440);
  applyFill(confirm, 'bg/surface');
  setRadius(confirm, 'radius/xl');
  confirm.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#111827'), a: 0.18 }, offset: { x: 0, y: 8 }, radius: 28, spread: 0, visible: true, blendMode: 'NORMAL' }];
  confirm.appendChild(text('Title', '封存這張卡片？', 'Heading / Auth Card'));
  confirm.appendChild(wrappedText('Body', '「Session Cookie 驗證流程」會從看板上移除。目前無法還原封存的卡片。', 384));
  const buttons = auto('Buttons', 'HORIZONTAL', { gap: 12 });
  buttons.appendChild(cardDialogButton('Outline', '取消', 96));
  buttons.appendChild(cardDialogButton('Primary', '封存', 116));
  confirm.appendChild(avatarFooter(384, [buttons]));
  return confirm;
}

function createBoardPhaseAComponents(root: FrameNode): void {
  const section = auto('Board Phase A components', 'VERTICAL', { gap: 24 });
  tag(section, 'board-phase-a-components');
  section.appendChild(text('Section title', 'Board / Phase A Cards', 'Heading / H2'));

  const fieldRow = auto('Card Form Field', 'HORIZONTAL', { gap: 24 });
  section.appendChild(fieldRow);
  componentSets['Card Form Field'] = componentSet(
    'Card Form Field',
    [
      cardFieldVariant('Title', 'Default'),
      cardFieldVariant('Title', 'Focused'),
      cardFieldVariant('Title', 'Error'),
      cardFieldVariant('Description', 'Default'),
    ],
    fieldRow,
  );

  const dialogRow = auto('Card Dialog', 'HORIZONTAL', { gap: 24 });
  section.appendChild(dialogRow);
  componentSets['Card Dialog'] = componentSet('Card Dialog', CARD_DIALOG_VARIANTS.map(([mode, state]) => cardDialogVariant(mode, state)), dialogRow);

  const confirmRow = auto('Archive Card Confirm row', 'HORIZONTAL', { gap: 24 });
  section.appendChild(confirmRow);
  const confirm = archiveCardConfirmComponent();
  tag(confirm, 'component');
  standaloneComponents[confirm.name] = confirm;
  confirmRow.appendChild(confirm);

  root.appendChild(section);
}

/** Phase A board: cards show the title only. */
function phaseABoardCard(titleValue: string, selected = false): FrameNode {
  const card = auto(`Card / ${titleValue}`, 'VERTICAL', { padding: [16], fill: 'bg/surface', radius: 'radius/lg' });
  hugHeight(card, 248);
  if (selected) applyStroke(card, 'action/primary', 2);
  card.appendChild(text('Title', titleValue, 'Label / Medium'));
  return card;
}

function phaseABoardBackdrop(selectedTitle?: string): FrameNode {
  const screen = auto('Board backdrop', 'VERTICAL', { fill: 'bg/canvas' });
  fixed(screen, 1440, 900);
  screen.appendChild(appHeader());
  const content = auto('Main content', 'VERTICAL', { gap: 28, padding: [32] });
  const heading = auto('Board name', 'VERTICAL', { gap: 6 });
  heading.appendChild(text('Breadcrumb', 'Jeffery 的工作區 / Flowboard 即時協作', 'Label / Small', 'text/secondary'));
  heading.appendChild(text('Title', '產品開發看板', 'Heading / H2'));
  content.appendChild(heading);
  const columns = auto('Kanban columns', 'HORIZONTAL', { gap: 16 });
  const data: Array<[string, string, string[]]> = [
    ['準備開始', 'flow/ready', ['規劃工作區首頁資訊架構', '建立新增看板 API']],
    ['正在進行', 'flow/active', ['Session Cookie 驗證流程']],
    ['等待檢視', 'flow/review', []],
    ['已完成', 'flow/done', []],
  ];
  data.forEach(([name, colorName, titles]) => {
    const column = boardColumn(name, String(titles.length).padStart(2, '0'), colorName, []);
    titles.forEach((titleValue, index) => column.insertChild(1 + index, phaseABoardCard(titleValue, titleValue === selectedTitle)));
    columns.appendChild(column);
  });
  content.appendChild(columns);
  screen.appendChild(content);
  return screen;
}

function cardDialogScreenPhaseA(mode: CardDialogMode): FrameNode {
  const screen = auto(`${mode === 'Create' ? 'Create Card' : 'Card Detail'} · Phase A / Desktop / 1440×900`, 'VERTICAL', { fill: 'bg/canvas' });
  fixed(screen, 1440, 900);
  screen.clipsContent = true;

  const background = phaseABoardBackdrop(mode === 'Detail' ? 'Session Cookie 驗證流程' : undefined);
  screen.appendChild(background);
  background.layoutPositioning = 'ABSOLUTE';
  background.x = 0;
  background.y = 0;

  const scrim = auto('Dialog scrim', 'VERTICAL', { fill: 'bg/dark' });
  fixed(scrim, 1440, 900);
  scrim.opacity = 0.62;
  screen.appendChild(scrim);
  scrim.layoutPositioning = 'ABSOLUTE';
  scrim.x = 0;
  scrim.y = 0;

  const dialog = instance(componentVariant('Card Dialog', `Mode=${mode}, State=Default`), 'Card dialog');
  screen.appendChild(dialog);
  dialog.layoutPositioning = 'ABSOLUTE';
  dialog.x = Math.round((1440 - dialog.width) / 2);
  dialog.y = Math.max(32, Math.round((900 - dialog.height) / 2));
  return screen;
}

function cardStatesScreenPhaseA(): FrameNode {
  const screen = auto('Card States · Phase A / Spec', 'VERTICAL', { gap: 24, padding: [40], fill: 'bg/canvas' });
  hugHeight(screen, 1440);
  screen.appendChild(text('Title', 'CARD STATES / PHASE A / SPEC PAGE', 'Heading / H2'));
  screen.appendChild(text('Description', 'A 階段卡片只有標題與描述；每個面板只呈現會改變的部分。', 'Body / Medium', 'text/secondary'));

  const panels: Array<{ name: string; note: string; build: () => SceneNode }> = [
    {
      name: '1　標題錯誤',
      note: '標題 trim 後為空或超過 200 字。前端先擋，後端 400 時同樣顯示在欄位下方；不清除使用者已輸入的描述。',
      build: () => instance(componentVariant('Card Dialog', 'Mode=Create, State=TitleError'), 'Card dialog title error'),
    },
    {
      name: '2　版本衝突（409）',
      note: '儲存或封存時別人已先修改。顯示提示，不覆蓋對方；「重新載入」會重新取得看板並以最新內容重開這張卡片。',
      build: () => instance(componentVariant('Card Dialog', 'Mode=Detail, State=Conflict'), 'Card dialog conflict'),
    },
    {
      name: '3　檢視者（VIEWER）唯讀',
      note: '內容以純文字呈現，沒有輸入框、儲存與封存；看板上也不顯示「＋ 新增卡片」。後端對 VIEWER 的修改一律回 404。',
      build: () => instance(componentVariant('Card Dialog', 'Mode=Detail, State=ReadOnly'), 'Card dialog read only'),
    },
    {
      name: '4　封存確認',
      note: '從卡片詳情按「封存卡片」後開啟。封存目前無法還原，所以一定要確認；封存中按鈕顯示「封存中…」並停用。',
      build: () => {
        // A plain frame (no Auto Layout) holds the scrim and centres the confirm dialog.
        const stage = figma.createFrame();
        stage.name = 'Archive confirm stage';
        stage.resize(640, 420);
        stage.fills = [{ ...solid(colors['bg/dark']), opacity: 0.62 }];
        stage.cornerRadius = radii['radius/xl'];
        const confirm = instance(localComponent('Archive Card Confirm'), 'Archive card confirm');
        stage.appendChild(confirm);
        confirm.x = Math.round((640 - confirm.width) / 2);
        confirm.y = Math.round((420 - confirm.height) / 2);
        return stage;
      },
    },
  ];

  for (let index = 0; index < panels.length; index += 2) {
    const row = auto(`State row ${index / 2 + 1}`, 'HORIZONTAL', { gap: 40 });
    row.counterAxisAlignItems = 'MIN';
    panels.slice(index, index + 2).forEach(({ name, note, build }) => {
      const panel = auto(`State / ${name}`, 'VERTICAL', { gap: 12 });
      panel.appendChild(text('State label', name, 'Heading / H3'));
      panel.appendChild(wrappedText('State note', note, 600, 'Body / Small', 'text/secondary'));
      panel.appendChild(build());
      row.appendChild(panel);
    });
    screen.appendChild(row);
  }
  return screen;
}

function boardPhaseAScreenFactories(): Array<() => FrameNode> {
  return [() => cardDialogScreenPhaseA('Create'), () => cardDialogScreenPhaseA('Detail'), cardStatesScreenPhaseA];
}

function boardPhaseASection(): FrameNode {
  const section = auto('Section / Board / Phase A Cards', 'VERTICAL', { gap: 24 });
  tag(section, 'board-phase-a-screens');
  section.appendChild(text('Section title', 'Board / Phase A Cards', 'Heading / H2'));
  const row = auto('Screens / Board / Phase A Cards', 'HORIZONTAL', { gap: 48 });
  row.counterAxisAlignItems = 'MIN';
  boardPhaseAScreenFactories().forEach((create) => {
    const screen = create();
    tag(screen, 'screen');
    row.appendChild(screen);
  });
  section.appendChild(row);
  return section;
}

async function generateBoardPhaseAOnly(): Promise<FrameNode> {
  const screensRoot = await existingGeneratedRoot('03 · Screens', 'Flowboard Screens');
  const componentsRoot = await existingGeneratedRoot('02 · Components', 'Flowboard Components');
  if (!screensRoot || !componentsRoot) throw new Error('Existing Flowboard Screens and Components are required; run Generate All first.');
  await buildFoundations();
  await hydrateComponentCache();
  if (!componentSets.Button || !componentSets['Task Card'] || !componentSets['Notification Trigger'] || !componentSets.Avatar) {
    throw new Error('Button, Task Card, Notification Trigger and Avatar components are required; run Generate All first.');
  }

  await figma.setCurrentPageAsync(screensRoot.parent as PageNode);
  screensRoot.children.find((child) => child.getPluginData(PLUGIN_KEY) === 'board-phase-a-screens')?.remove();
  await figma.setCurrentPageAsync(componentsRoot.parent as PageNode);
  componentsRoot.children.find((child) => child.getPluginData(PLUGIN_KEY) === 'board-phase-a-components')?.remove();
  createBoardPhaseAComponents(componentsRoot);

  await figma.setCurrentPageAsync(screensRoot.parent as PageNode);
  screensRoot.appendChild(boardPhaseASection());
  return screensRoot;
}

// ── v17 · Board / Phase A+ Category & Labels ────────────────────────────────
// Sources: design/card-dialog-phase-a-plus.svg, card-taxonomy-states-phase-a-plus.svg
// (docs/features/board.md §4.5: one category per card with 14 colors, up to 5 plain-text labels).

type CategoryColorKey = (typeof categoryColorKeys)[number];
type TaxonomyFieldKind = 'Category' | 'Labels';
type TaxonomyFieldState = 'Default' | 'Focused' | 'Limit' | 'Error';
type BoardCardAPlusContent = 'Full' | 'CategoryOnly' | 'LabelsOnly' | 'TitleOnly';

const TAXONOMY_FIELD_VARIANTS: ReadonlyArray<[TaxonomyFieldKind, TaxonomyFieldState]> = [
  ['Category', 'Default'],
  ['Category', 'Focused'],
  ['Labels', 'Default'],
  ['Labels', 'Focused'],
  ['Labels', 'Limit'],
  ['Labels', 'Error'],
];

const TAXONOMY_ICONS = {
  chevron: '<path d="m6 9 6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  search: '<circle cx="11" cy="11" r="7" stroke="currentColor" stroke-width="2"/><path d="m16.5 16.5 4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  check: '<path d="m5 12 5 5 9-10" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  xSmall: '<path d="m7 7 10 10M17 7 7 17" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
};

/** Flexible gap for horizontal rows; call after the parent has been appended to. */
function appendSpacer(row: FrameNode): void {
  const spacer = figma.createFrame();
  spacer.name = 'Spacer';
  spacer.fills = [];
  spacer.resize(1, 1);
  row.appendChild(spacer);
  spacer.layoutGrow = 1;
}

function categoryChipVariant(colorKey: CategoryColorKey): ComponentNode {
  const chip = figma.createComponent();
  chip.name = `Color=${colorKey}`;
  chip.description = 'board/CategoryChip · 一張卡片最多一個類別；顏色來自 contracts CARD_CATEGORY_COLOR_KEYS';
  chip.layoutMode = 'HORIZONTAL';
  chip.primaryAxisSizingMode = 'AUTO';
  chip.counterAxisSizingMode = 'AUTO';
  setPadding(chip, 2, 10);
  applyFill(chip, `category/${colorKey}-soft`);
  setRadius(chip, 'radius/full');
  chip.appendChild(text('Label', '類別', 'Label / Small', `category/${colorKey}`));
  return chip;
}

function categoryChip(colorKey: CategoryColorKey, label: string): InstanceNode | FrameNode {
  const chip = instance(componentVariant('Category Chip', `Color=${colorKey}`), `Category chip / ${label}`);
  overrideText(chip, 'Label', label);
  return chip;
}

function labelChipComponent(): ComponentNode {
  const chip = figma.createComponent();
  chip.name = 'Label Chip';
  chip.description = 'board/LabelChip · 標籤沒有顏色；× 移除；輸入框為空時 Backspace 移除最後一個';
  chip.layoutMode = 'HORIZONTAL';
  chip.primaryAxisSizingMode = 'AUTO';
  chip.counterAxisSizingMode = 'AUTO';
  chip.counterAxisAlignItems = 'CENTER';
  chip.itemSpacing = 6;
  setPadding(chip, 4, 8, 4, 12);
  applyFill(chip, 'bg/canvas');
  setRadius(chip, 'radius/sm');
  chip.appendChild(text('Label', 'Auth', 'Label / Small'));
  chip.appendChild(icon('Remove icon', TAXONOMY_ICONS.xSmall, 14, 'text/secondary'));
  return chip;
}

function labelChip(label: string): InstanceNode | FrameNode {
  const chip = instance(localComponent('Label Chip'), `Label chip / ${label}`);
  overrideText(chip, 'Label', label);
  return chip;
}

function taxonomyFieldVariant(kind: TaxonomyFieldKind, state: TaxonomyFieldState): ComponentNode {
  const width = 536;
  const field = figma.createComponent();
  field.name = `Kind=${kind}, State=${state}`;
  field.description = kind === 'Category'
    ? 'board/CardCategoryField · 可篩選的下拉選單；選取送 categoryId，「不設定類別」送 null'
    : 'board/CardLabelsField · 最多 5 個；Enter 選取既有或建立新標籤；送出時 labelIds 整組取代';
  field.layoutMode = 'VERTICAL';
  field.itemSpacing = 8;
  field.fills = [];
  hugHeight(field, width);

  const label = auto('Label row', 'HORIZONTAL', { gap: 8 });
  label.appendChild(text('Label', kind === 'Category' ? '類別' : '標籤', 'Label / Medium'));
  label.appendChild(text('Hint', '選填', 'Body / Small', 'text/secondary'));
  field.appendChild(label);

  const control = auto('Control', 'HORIZONTAL', { gap: 8, padding: [0, 12], fill: 'bg/surface', radius: 'radius/md' });
  fixed(control, width, 52);
  control.counterAxisAlignItems = 'CENTER';
  const strokeColor = state === 'Focused' ? 'action/primary' : state === 'Error' ? 'action/primary-hover' : 'border/strong';
  applyStroke(control, strokeColor, state === 'Default' || state === 'Limit' ? 1 : 2);

  if (kind === 'Category') {
    if (state === 'Focused') {
      control.appendChild(icon('Search icon', TAXONOMY_ICONS.search, 20, 'text/secondary'));
      control.appendChild(text('Value', '搜尋或建立類別', 'Body / Medium', 'text/tertiary'));
    } else {
      control.appendChild(categoryChip('mint', '後端'));
      appendSpacer(control);
      control.appendChild(icon('Chevron icon', TAXONOMY_ICONS.chevron, 20, 'text/secondary'));
    }
  } else if (state === 'Error') {
    control.appendChild(text('Value', 'Socket handshake middleware 驗證', 'Body / Medium'));
  } else {
    const chips = state === 'Limit' ? ['Auth', 'Backend', 'Board', 'Testing', 'UX'] : state === 'Focused' ? ['Auth'] : ['Auth', 'Backend'];
    chips.forEach((name) => control.appendChild(labelChip(name)));
    if (state === 'Focused') control.appendChild(text('Value', 'Fr', 'Body / Medium'));
    if (state === 'Default') control.appendChild(text('Value', '輸入後按 Enter 新增', 'Body / Medium', 'text/tertiary'));
  }
  field.appendChild(control);
  stretch(control);

  if (kind === 'Labels') {
    const meta = auto('Meta row', 'HORIZONTAL', { gap: 12 });
    meta.counterAxisAlignItems = 'CENTER';
    meta.primaryAxisAlignItems = 'SPACE_BETWEEN';
    hugHeight(meta, width);
    const helperCopy: Record<TaxonomyFieldState, [string, string]> = {
      Default: ['可選擇既有標籤或建立新標籤，依名稱排序顯示。', 'text/secondary'],
      Focused: ['', 'text/secondary'],
      Limit: ['已達 5 個標籤上限，移除後才能再新增。', 'text/secondary'],
      Error: ['標籤名稱最多 20 字', 'action/primary-hover'],
    };
    const [helper, helperColor] = helperCopy[state];
    meta.appendChild(text('Helper', helper, 'Body / Small', helperColor));
    const counter = state === 'Limit' ? '5 / 5' : state === 'Focused' ? '1 / 5' : state === 'Error' ? '0 / 5' : '2 / 5';
    meta.appendChild(text('Counter', counter, 'Label / Small', state === 'Limit' ? 'action/primary-hover' : 'text/secondary'));
    field.appendChild(meta);
    stretch(meta);
  }
  return field;
}

function taxonomyField(kind: TaxonomyFieldKind, state: TaxonomyFieldState): InstanceNode | FrameNode {
  return instance(componentVariant('Card Taxonomy Field', `Kind=${kind}, State=${state}`), `${kind} field`);
}

function menuSurface(name: string, width: number): FrameNode {
  const menu = auto(name, 'VERTICAL', { gap: 4, padding: [8], fill: 'bg/surface', radius: 'radius/lg' });
  applyStroke(menu, 'border/default');
  hugHeight(menu, width);
  menu.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#111827'), a: 0.16 }, offset: { x: 0, y: 8 }, radius: 20, spread: 0, visible: true, blendMode: 'NORMAL' }];
  return menu;
}

/**
 * Fixed-width row; the trailing node is pushed right with SPACE_BETWEEN.
 * (A growing spacer inside a Hug row makes Figma freeze the row at its hugged width and clip the rest.)
 */
function menuRow(name: string, children: SceneNode[], options: { highlighted?: boolean; trailing?: SceneNode; width?: number } = {}): FrameNode {
  const row = auto(name, 'HORIZONTAL', { gap: 8, padding: [10, 8], radius: 'radius/sm', fill: options.highlighted ? 'bg/subtle' : undefined });
  row.counterAxisAlignItems = 'CENTER';
  row.primaryAxisAlignItems = 'SPACE_BETWEEN';
  row.resize(options.width ?? 520, 40);
  row.primaryAxisSizingMode = 'FIXED';
  row.counterAxisSizingMode = 'AUTO';
  const leading = auto('Leading', 'HORIZONTAL', { gap: 8 });
  leading.counterAxisAlignItems = 'CENTER';
  children.forEach((child) => leading.appendChild(child));
  row.appendChild(leading);
  if (options.trailing) row.appendChild(options.trailing);
  return row;
}

function categorySwatch(colorKey: CategoryColorKey, selected: boolean): FrameNode {
  const ring = auto(`Swatch / ${colorKey}`, 'HORIZONTAL', { padding: [3], radius: 'radius/full' });
  if (selected) applyStroke(ring, 'text/primary', 2);
  const dot = figma.createEllipse();
  dot.name = 'Color';
  dot.resize(24, 24);
  applyFill(dot, `category/${colorKey}-soft`);
  applyStroke(dot, `category/${colorKey}`);
  ring.appendChild(dot);
  return ring;
}

function categoryMenuVariant(state: 'List' | 'Create'): ComponentNode {
  const width = 536;
  const menu = figma.createComponent();
  menu.name = `State=${state}`;
  menu.description = state === 'List'
    ? 'board/CategoryMenu · 依 normalizedName 排序；目前選取打勾；「不設定類別」送 categoryId: null'
    : 'board/CategoryMenu create · 名稱不存在（不分大小寫）時出現；14 色，預設第一個未使用的顏色；POST /board/addCategory；409／7002 達 50 個上限';
  menu.layoutMode = 'VERTICAL';
  menu.itemSpacing = 4;
  setPadding(menu, 8);
  hugHeight(menu, width);
  applyFill(menu, 'bg/surface');
  applyStroke(menu, 'border/default');
  setRadius(menu, 'radius/lg');
  menu.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#111827'), a: 0.16 }, offset: { x: 0, y: 8 }, radius: 20, spread: 0, visible: true, blendMode: 'NORMAL' }];

  if (state === 'List') {
    appendStretched(menu, menuRow('None option', [text('Label', '不設定類別', 'Body / Medium', 'text/secondary')]));
    appendStretched(menu, avatarDivider(width - 16));
    const items: Array<[CategoryColorKey, string]> = [['coral', '企劃'], ['lavender', '前端'], ['mint', '後端'], ['amber', '設計']];
    items.forEach(([colorKey, name]) => {
      const selected = name === '後端';
      appendStretched(menu, menuRow(`Option / ${name}`, [categoryChip(colorKey, name)], {
        highlighted: selected,
        trailing: selected ? icon('Check icon', TAXONOMY_ICONS.check, 20, 'action/primary-hover') : undefined,
      }));
    });
    appendStretched(menu, menuRow('Footer', [text('Label', '依名稱排序 · 共 4 個類別', 'Label / Small', 'text/secondary')]));
    return menu;
  }

  appendStretched(menu, menuRow('Empty', [text('Label', '沒有符合「文件」的類別', 'Body / Small', 'text/secondary')]));
  appendStretched(menu, avatarDivider(width - 16));
  appendStretched(menu, menuRow('Create option', [icon('Plus icon', CARD_ICONS.plus, 20, 'action/primary-hover'), text('Label', '建立「文件」', 'Label / Medium', 'action/primary-hover')]));
  const picker = auto('Color picker', 'VERTICAL', { gap: 8, padding: [4, 8] });
  picker.appendChild(text('Label', '類別色彩', 'Body / Small', 'text/secondary'));
  const swatches = auto('Swatches', 'HORIZONTAL', { gap: 4 });
  // coral is already used by 企劃, so the first unused color (rose) is preselected.
  categoryColorKeys.forEach((colorKey) => swatches.appendChild(categorySwatch(colorKey, colorKey === 'rose')));
  picker.appendChild(swatches);
  appendStretched(menu, picker);
  const buttons = auto('Buttons', 'HORIZONTAL', { gap: 12 });
  buttons.appendChild(avatarButton('Outline', '取消', 96, 40));
  buttons.appendChild(avatarButton('Primary', '建立', 96, 40));
  appendStretched(menu, menuRow('Preview and actions', [
    text('Preview label', '預覽', 'Body / Small', 'text/secondary'),
    categoryChip('rose', '文件'),
  ], { trailing: buttons }));
  appendStretched(menu, menuRow('Limit error', [text('Label', '已達 50 個上限時（409 / 7002）：「這個專案的類別已達 50 個上限」', 'Body / Small', 'action/primary-hover')]));
  return menu;
}

function labelSuggestionsComponent(): ComponentNode {
  const width = 536;
  const menu = figma.createComponent();
  menu.name = 'Label Suggestions';
  menu.description = 'board/LabelSuggestions · 列出名稱包含輸入文字的既有標籤（不含已選）；Enter 選取第一個；完全相同（不分大小寫）沿用既有；POST /board/addLabel';
  menu.layoutMode = 'VERTICAL';
  menu.itemSpacing = 4;
  setPadding(menu, 8);
  hugHeight(menu, width);
  applyFill(menu, 'bg/surface');
  applyStroke(menu, 'border/default');
  setRadius(menu, 'radius/lg');
  menu.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#111827'), a: 0.16 }, offset: { x: 0, y: 8 }, radius: 20, spread: 0, visible: true, blendMode: 'NORMAL' }];
  appendStretched(menu, menuRow('Option / Frontend', [text('Label', 'Frontend', 'Body / Medium')], {
    highlighted: true,
    trailing: text('Shortcut', 'Enter 選取', 'Label / Small', 'text/secondary'),
  }));
  appendStretched(menu, menuRow('Create option', [icon('Plus icon', CARD_ICONS.plus, 20, 'action/primary-hover'), text('Label', '建立「Fr」', 'Label / Medium', 'action/primary-hover')]));
  return menu;
}

function boardCardAPlusVariant(content: BoardCardAPlusContent): ComponentNode {
  const card = figma.createComponent();
  card.name = `Content=${content}`;
  card.description = 'board/BoardCard · 類別 chip 在標題上方；標籤以「·」串接在標題下方，單行省略；沒有時不顯示該行';
  card.layoutMode = 'VERTICAL';
  card.itemSpacing = 8;
  setPadding(card, 16);
  hugHeight(card, 256);
  applyFill(card, 'bg/surface');
  setRadius(card, 'radius/lg');
  const data: Record<BoardCardAPlusContent, { title: string; category?: [CategoryColorKey, string]; labels?: string }> = {
    Full: { title: 'Session Cookie 驗證流程', category: ['mint', '後端'], labels: 'Auth · Backend' },
    CategoryOnly: { title: '看板卡片樣式', category: ['lavender', '前端'] },
    LabelsOnly: { title: '整理 Bruno 測試順序', labels: 'Board · Testing' },
    TitleOnly: { title: '整理部署文件' },
  };
  const { title: titleValue, category, labels } = data[content];
  if (category) card.appendChild(categoryChip(category[0], category[1]));
  card.appendChild(text('Title', titleValue, 'Label / Medium'));
  if (labels) card.appendChild(text('Labels', labels, 'Body / Small', 'text/secondary'));
  return card;
}

function cardDialogAPlusVariant(mode: 'Create' | 'Detail'): ComponentNode {
  const create = mode === 'Create';
  const width = create ? 600 : 680;
  const contentWidth = width - 64;
  const dialog = figma.createComponent();
  dialog.name = create ? 'Mode=Create, State=Default' : 'Mode=Detail, State=ReadOnly';
  dialog.description = create
    ? 'board/CreateCardDialog A+ · addCard 加上 categoryId、labelIds；新類別／標籤先呼叫 addCategory／addLabel 取得 id'
    : 'board/CardDetailDialog A+ VIEWER · 類別與標籤以純文字呈現；沒有時顯示「沒有類別」「沒有標籤」';
  dialog.layoutMode = 'VERTICAL';
  dialog.itemSpacing = 0;
  hugHeight(dialog, width);
  applyFill(dialog, 'bg/surface');
  setRadius(dialog, 'radius/xl');
  dialog.clipsContent = true;
  dialog.effects = [{ type: 'DROP_SHADOW', color: { ...hex('#111827'), a: 0.24 }, offset: { x: 0, y: 16 }, radius: 24, spread: 0, visible: true, blendMode: 'NORMAL' }];

  const header = auto('Dialog header', 'HORIZONTAL', { padding: [32, 32, 20, 32] });
  header.primaryAxisAlignItems = 'SPACE_BETWEEN';
  hugHeight(header, width);
  const titleCopy = auto('Title copy', 'VERTICAL', { gap: 4 });
  titleCopy.appendChild(text('Eyebrow', create ? '卡片' : '卡片 · 位於「正在進行」', 'Label / Small', 'text/secondary'));
  titleCopy.appendChild(text('Title', create ? '新增卡片' : '卡片詳情', 'Heading / H2'));
  header.appendChild(titleCopy);
  header.appendChild(avatarIconButton('Close button', CARD_ICONS.close, 44));
  dialog.appendChild(header);
  dialog.appendChild(avatarDivider(width));

  const body = auto('Dialog body', 'VERTICAL', { gap: create ? 16 : 20, padding: [20, 32] });
  hugHeight(body, width);
  if (create) {
    const rail = auto('Target column', 'HORIZONTAL', { gap: 12, padding: [10, 12], fill: 'bg/subtle', radius: 'radius/md' });
    applyStroke(rail, 'border/default');
    rail.counterAxisAlignItems = 'CENTER';
    hugHeight(rail, contentWidth);
    const accent = figma.createRectangle(); accent.name = 'Column accent'; accent.resize(4, 32); accent.cornerRadius = 2; applyFill(accent, 'flow/ready');
    rail.appendChild(accent);
    const railCopy = auto('Column copy', 'VERTICAL', { gap: 2 });
    rail.appendChild(railCopy);
    railCopy.layoutGrow = 1;
    railCopy.appendChild(text('Label', '新增至', 'Body / Small', 'text/secondary'));
    railCopy.appendChild(text('Column', '準備開始', 'Label / Medium'));
    rail.appendChild(text('Position', '新增在欄位最下面', 'Body / Small', 'text/secondary'));
    body.appendChild(rail);
    appendStretched(body, cardField('Title', 'Default', { value: '建立使用者註冊 API', counter: '11 / 200', hint: '' }));
    appendStretched(body, taxonomyField('Category', 'Default'));
    appendStretched(body, taxonomyField('Labels', 'Default'));
    appendStretched(body, cardField('Description', 'Default', { value: '完成註冊 API 與 DTO 驗證。', counter: '16 / 5000', controlHeight: 88 }));
  } else {
    body.appendChild(viewerBadge());
    body.appendChild(wrappedText('Card title', 'Session Cookie 驗證流程', contentWidth, 'Heading / Auth Card'));
    const categoryRow = auto('Category', 'HORIZONTAL', { gap: 16 });
    categoryRow.counterAxisAlignItems = 'CENTER';
    categoryRow.appendChild(text('Label', '類別', 'Label / Medium'));
    categoryRow.appendChild(categoryChip('mint', '後端'));
    body.appendChild(categoryRow);
    const labelsRow = auto('Labels', 'HORIZONTAL', { gap: 16 });
    labelsRow.appendChild(text('Label', '標籤', 'Label / Medium'));
    labelsRow.appendChild(text('Value', 'Auth · Backend', 'Body / Medium'));
    body.appendChild(labelsRow);
    const description = auto('Description', 'VERTICAL', { gap: 8 });
    description.appendChild(text('Label', '描述', 'Label / Medium'));
    description.appendChild(wrappedText('Value', '使用隨機 session id 作為 Cookie 值；Redis 保存雜湊後的 key。', contentWidth));
    body.appendChild(description);
    body.appendChild(text('Card meta', '建立於 2026/11/03 10:42　·　最後更新 2026/11/03 11:05', 'Body / Small', 'text/secondary'));
  }
  dialog.appendChild(body);
  dialog.appendChild(avatarDivider(width));

  const footerWrap = auto('Footer wrap', 'VERTICAL', { padding: [24, 32, 32, 32] });
  hugHeight(footerWrap, width);
  let footer: FrameNode;
  if (create) {
    const hint = text('Footer hint', '建立後可在卡片詳情中修改。', 'Body / Small', 'text/secondary');
    const buttons = auto('Buttons', 'HORIZONTAL', { gap: 12 });
    buttons.appendChild(cardDialogButton('Outline', '取消', 96));
    buttons.appendChild(cardDialogButton('Primary', '建立', 108));
    footer = avatarFooter(contentWidth, [hint, buttons], true);
  } else {
    footer = avatarFooter(contentWidth, [cardDialogButton('Outline', '關閉', 96)]);
  }
  footer.resize(contentWidth, 48);
  footerWrap.appendChild(footer);
  dialog.appendChild(footerWrap);
  return dialog;
}

function registerStandalone(row: FrameNode, component: ComponentNode): void {
  tag(component, 'component');
  standaloneComponents[component.name] = component;
  row.appendChild(component);
}

function createBoardPhaseAPlusComponents(root: FrameNode): void {
  const section = auto('Board Phase A+ components', 'VERTICAL', { gap: 24 });
  tag(section, 'board-phase-a-plus-components');
  section.appendChild(text('Section title', 'Board / Phase A+ Category & Labels', 'Heading / H2'));
  // Append the section first: instances of the chips are created inside later variants.
  root.appendChild(section);

  const chipRow = auto('Category Chip', 'HORIZONTAL', { gap: 24 });
  section.appendChild(chipRow);
  componentSets['Category Chip'] = componentSet('Category Chip', categoryColorKeys.map(categoryChipVariant), chipRow);

  const labelRow = auto('Label Chip row', 'HORIZONTAL', { gap: 24 });
  section.appendChild(labelRow);
  registerStandalone(labelRow, labelChipComponent());

  const fieldRow = auto('Card Taxonomy Field', 'HORIZONTAL', { gap: 24 });
  section.appendChild(fieldRow);
  componentSets['Card Taxonomy Field'] = componentSet('Card Taxonomy Field', TAXONOMY_FIELD_VARIANTS.map(([kind, state]) => taxonomyFieldVariant(kind, state)), fieldRow);

  const menuRowFrame = auto('Category Menu', 'HORIZONTAL', { gap: 24 });
  section.appendChild(menuRowFrame);
  componentSets['Category Menu'] = componentSet('Category Menu', [categoryMenuVariant('List'), categoryMenuVariant('Create')], menuRowFrame);

  const suggestionRow = auto('Label Suggestions row', 'HORIZONTAL', { gap: 24 });
  section.appendChild(suggestionRow);
  registerStandalone(suggestionRow, labelSuggestionsComponent());

  const cardRow = auto('Board Card A+', 'HORIZONTAL', { gap: 24 });
  section.appendChild(cardRow);
  componentSets['Board Card A+'] = componentSet('Board Card A+', (['Full', 'CategoryOnly', 'LabelsOnly', 'TitleOnly'] as const).map(boardCardAPlusVariant), cardRow);

  const dialogRow = auto('Card Dialog A+', 'HORIZONTAL', { gap: 24 });
  section.appendChild(dialogRow);
  componentSets['Card Dialog A+'] = componentSet('Card Dialog A+', [cardDialogAPlusVariant('Create'), cardDialogAPlusVariant('Detail')], dialogRow);
}

function phaseAPlusBoardBackdrop(): FrameNode {
  const screen = auto('Board backdrop', 'VERTICAL', { fill: 'bg/canvas' });
  fixed(screen, 1440, 900);
  screen.appendChild(appHeader());
  const content = auto('Main content', 'VERTICAL', { gap: 28, padding: [32] });
  const heading = auto('Board name', 'VERTICAL', { gap: 6 });
  heading.appendChild(text('Breadcrumb', 'Jeffery 的工作區 / Flowboard 即時協作', 'Label / Small', 'text/secondary'));
  heading.appendChild(text('Title', '產品開發看板', 'Heading / H2'));
  content.appendChild(heading);
  const columns = auto('Kanban columns', 'HORIZONTAL', { gap: 16 });
  const data: Array<[string, string, BoardCardAPlusContent[]]> = [
    ['準備開始', 'flow/ready', ['CategoryOnly', 'TitleOnly']],
    ['正在進行', 'flow/active', ['Full']],
    ['等待檢視', 'flow/review', ['LabelsOnly']],
    ['已完成', 'flow/done', []],
  ];
  data.forEach(([name, colorName, cards]) => {
    const column = boardColumn(name, String(cards.length).padStart(2, '0'), colorName, []);
    cards.forEach((content, index) => column.insertChild(1 + index, instance(componentVariant('Board Card A+', `Content=${content}`), `Card / ${content}`)));
    columns.appendChild(column);
  });
  content.appendChild(columns);
  screen.appendChild(content);
  return screen;
}

function cardDialogScreenPhaseAPlus(): FrameNode {
  const screen = auto('Card Dialog · Phase A+ / Desktop / 1440×900', 'VERTICAL', { fill: 'bg/canvas' });
  fixed(screen, 1440, 900);
  screen.clipsContent = true;
  const layers: SceneNode[] = [phaseAPlusBoardBackdrop()];
  const scrim = auto('Dialog scrim', 'VERTICAL', { fill: 'bg/dark' });
  fixed(scrim, 1440, 900);
  scrim.opacity = 0.62;
  layers.push(scrim);
  layers.forEach((layer) => {
    screen.appendChild(layer);
    (layer as FrameNode).layoutPositioning = 'ABSOLUTE';
    layer.x = 0;
    layer.y = 0;
  });
  const dialog = instance(componentVariant('Card Dialog A+', 'Mode=Create'), 'Card dialog');
  screen.appendChild(dialog);
  dialog.layoutPositioning = 'ABSOLUTE';
  dialog.x = Math.round((1440 - dialog.width) / 2);
  dialog.y = Math.max(16, Math.round((900 - dialog.height) / 2));
  return screen;
}

function taxonomyStatesScreenPhaseAPlus(): FrameNode {
  const screen = auto('Card Category + Label States · Phase A+ / Spec', 'VERTICAL', { gap: 24, padding: [40], fill: 'bg/canvas' });
  hugHeight(screen, 1440);
  screen.appendChild(text('Title', 'CARD CATEGORY + LABEL STATES / PHASE A+ / SPEC PAGE', 'Heading / H2'));
  screen.appendChild(text('Description', '類別一張卡片最多一個（14 色），標籤最多 5 個、沒有顏色；每個面板只呈現會改變的部分。', 'Body / Medium', 'text/secondary'));

  const stack = (name: string, children: SceneNode[]): FrameNode => {
    const frame = auto(name, 'VERTICAL', { gap: 8 });
    children.forEach((child) => frame.appendChild(child));
    return frame;
  };

  const panels: Array<{ name: string; note: string; build: () => SceneNode }> = [
    {
      name: '1　看板上的卡片',
      note: '類別是標題上方的色塊 chip；標籤是標題下方以「·」串接的灰色小字，依名稱排序、單行省略。沒有類別或標籤時不顯示那一行。',
      build: () => {
        const grid = auto('Card variants', 'VERTICAL', { gap: 16, padding: [24], fill: 'bg/subtle', radius: 'radius/xl' });
        applyStroke(grid);
        const pairs: Array<[BoardCardAPlusContent, BoardCardAPlusContent]> = [['Full', 'CategoryOnly'], ['LabelsOnly', 'TitleOnly']];
        pairs.forEach((pair, index) => {
          const line = auto(`Card row ${index + 1}`, 'HORIZONTAL', { gap: 16 });
          line.counterAxisAlignItems = 'MIN';
          pair.forEach((content) => line.appendChild(instance(componentVariant('Board Card A+', `Content=${content}`), `Card / ${content}`)));
          grid.appendChild(line);
        });
        return grid;
      },
    },
    {
      name: '2　類別選單',
      note: '點類別欄位展開，可輸入文字篩選；目前選取的打勾。「不設定類別」會把類別移除（送出 categoryId: null）。',
      build: () => stack('Category menu open', [
        taxonomyField('Category', 'Focused'),
        instance(componentVariant('Category Menu', 'State=List'), 'Category menu'),
      ]),
    },
    {
      name: '3　建立新類別',
      note: '輸入的名稱不存在（不分大小寫）時，最下面出現「建立」。展開 14 色，預設第一個尚未使用的顏色。名稱 trim 後 1–20 字。',
      build: () => {
        const field = taxonomyField('Category', 'Focused');
        overrideText(field, 'Value', '文件');
        return stack('Category create', [field, instance(componentVariant('Category Menu', 'State=Create'), 'Category menu create')]);
      },
    },
    {
      name: '4　標籤建議',
      note: '輸入時列出名稱包含文字的既有標籤；Enter 選取第一個。完全相同（不分大小寫）的名稱會沿用既有標籤，不會重複建立。已選的標籤不在清單中。',
      build: () => stack('Label suggestions open', [
        taxonomyField('Labels', 'Focused'),
        instance(localComponent('Label Suggestions'), 'Label suggestions'),
      ]),
    },
    {
      name: '5　標籤上限與名稱錯誤',
      note: '一張卡片最多 5 個標籤，達到上限時隱藏輸入；名稱超過 20 字時不建立，顯示錯誤。專案 200 個上限回 409 / 7003。',
      build: () => stack('Label limit and error', [taxonomyField('Labels', 'Limit'), taxonomyField('Labels', 'Error')]),
    },
    {
      name: '6　檢視者（VIEWER）唯讀',
      note: '類別與標籤以純文字呈現，沒有選單與輸入；沒有設定時顯示「沒有類別」「沒有標籤」。',
      build: () => instance(componentVariant('Card Dialog A+', 'Mode=Detail'), 'Card dialog read only'),
    },
  ];

  for (let index = 0; index < panels.length; index += 2) {
    const row = auto(`State row ${index / 2 + 1}`, 'HORIZONTAL', { gap: 40 });
    row.counterAxisAlignItems = 'MIN';
    panels.slice(index, index + 2).forEach(({ name, note, build }) => {
      const panel = auto(`State / ${name}`, 'VERTICAL', { gap: 12 });
      panel.appendChild(text('State label', name, 'Heading / H3'));
      panel.appendChild(wrappedText('State note', note, 600, 'Body / Small', 'text/secondary'));
      panel.appendChild(build());
      row.appendChild(panel);
    });
    screen.appendChild(row);
  }
  return screen;
}

function boardPhaseAPlusScreenFactories(): Array<() => FrameNode> {
  return [cardDialogScreenPhaseAPlus, taxonomyStatesScreenPhaseAPlus];
}

function boardPhaseAPlusSection(): FrameNode {
  const section = auto('Section / Board / Phase A+ Category & Labels', 'VERTICAL', { gap: 24 });
  tag(section, 'board-phase-a-plus-screens');
  section.appendChild(text('Section title', 'Board / Phase A+ Category & Labels', 'Heading / H2'));
  const row = auto('Screens / Board / Phase A+ Category & Labels', 'HORIZONTAL', { gap: 48 });
  row.counterAxisAlignItems = 'MIN';
  boardPhaseAPlusScreenFactories().forEach((create) => {
    const screen = create();
    tag(screen, 'screen');
    row.appendChild(screen);
  });
  section.appendChild(row);
  return section;
}

async function generateBoardPhaseAPlusOnly(): Promise<FrameNode> {
  const screensRoot = await existingGeneratedRoot('03 · Screens', 'Flowboard Screens');
  const componentsRoot = await existingGeneratedRoot('02 · Components', 'Flowboard Components');
  if (!screensRoot || !componentsRoot) throw new Error('Existing Flowboard Screens and Components are required; run Generate All first.');
  await buildFoundations();
  await hydrateComponentCache();
  if (!componentSets.Button || !componentSets['Task Card'] || !componentSets['Card Form Field']) {
    throw new Error('Button, Task Card and Card Form Field components are required; run Board Phase A or Generate All first.');
  }

  await figma.setCurrentPageAsync(screensRoot.parent as PageNode);
  screensRoot.children.find((child) => child.getPluginData(PLUGIN_KEY) === 'board-phase-a-plus-screens')?.remove();
  await figma.setCurrentPageAsync(componentsRoot.parent as PageNode);
  componentsRoot.children.find((child) => child.getPluginData(PLUGIN_KEY) === 'board-phase-a-plus-components')?.remove();
  createBoardPhaseAPlusComponents(componentsRoot);

  await figma.setCurrentPageAsync(screensRoot.parent as PageNode);
  screensRoot.appendChild(boardPhaseAPlusSection());
  return screensRoot;
}

type AddColumnViewport = 'Desktop' | 'Mobile';

const addColumnSwatches = { Coral: 'flow/ready', Mint: 'flow/active', Amber: 'flow/review', Violet: 'flow/done' } as const;
const addColumnColors = Object.keys(addColumnSwatches) as Array<keyof typeof addColumnSwatches>;
const addColumnViewports = ['Desktop', 'Mobile'] as const;
const addColumnComponentsTag = 'board-add-column-components';
const addColumnScreensTag = 'board-add-column-screens';
const addColumnSwatchName = 'Board Column Swatch';
const addColumnDialogName = 'Board Add Column Dialog';
const addColumnSectionName = 'Board / Add Column';

function addColumnSwatch(viewport: AddColumnViewport, color: keyof typeof addColumnSwatches, selected: boolean): ComponentNode {
  const mobile = viewport === 'Mobile';
  const swatch = figma.createComponent();
  swatch.name = `Viewport=${viewport}, Color=${color}, Selected=${selected ? 'Yes' : 'No'}`;
  swatch.description = `欄位顏色 · ${color} · ${selected ? '已選取' : '未選取'}`;
  swatch.layoutMode = 'HORIZONTAL';
  fixed(swatch, mobile ? 155 : 108, mobile ? 48 : 60);
  swatch.primaryAxisAlignItems = swatch.counterAxisAlignItems = 'CENTER';
  setRadius(swatch, 'radius/md');
  applyFill(swatch, selected ? 'action/primary-soft' : 'bg/surface');
  applyStroke(swatch, selected ? 'action/primary-hover' : 'border/strong');

  const dot = figma.createEllipse();
  const diameter = mobile ? 24 : 28;
  dot.name = `${color} color`;
  dot.resize(diameter, diameter);
  applyFill(dot, addColumnSwatches[color]);
  swatch.appendChild(dot);

  if (selected) {
    const check = icon('Selected', '<path d="m5 12 4 4 9-9" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>', mobile ? 20 : 16, 'text/primary');
    swatch.appendChild(check);
    check.layoutPositioning = 'ABSOLUTE';
    check.x = swatch.width - (mobile ? 37 : 25);
    check.y = mobile ? 14 : 8;
    check.constraints = { horizontal: 'MAX', vertical: mobile ? 'CENTER' : 'MIN' };
  }
  return swatch;
}

function columnNameField(width: number, mobile: boolean, editing: boolean): FrameNode {
  const field = auto('欄位名稱 / Focused', 'VERTICAL', { gap: 4, padding: [mobile ? 21 : 22, 0, 0] });
  const label = auto('Field label', 'HORIZONTAL', { gap: 6 });
  label.appendChild(text('Label', '欄位名稱', 'Label / Medium'));
  label.appendChild(text('Required', '*', 'Label / Medium', 'feedback/danger'));
  field.appendChild(label);

  const input = auto('Name input', 'HORIZONTAL', { gap: 2, padding: [0, 14], fill: 'bg/surface', stroke: 'action/primary', radius: 'radius/md' });
  fixed(input, width, 48);
  input.counterAxisAlignItems = 'CENTER';
  input.effects = [{ type: 'DROP_SHADOW', color: { ...hex(colors['action/primary-soft']), a: 1 }, offset: { x: 0, y: 0 }, radius: 0, spread: 3, visible: true, blendMode: 'NORMAL' }];
  const empty = mobile && !editing;
  const value = editing ? '等待檢視' : empty ? '例如：等待部署' : '等待部署';
  input.appendChild(text(empty ? 'Placeholder' : 'Value', value, mobile ? 'Body / Large' : 'Body / Medium', empty ? 'text/secondary' : 'text/primary'));
  if (!empty) input.appendChild(recoveryRectangle('Caret', 1, 18, 'text/primary', 0));
  field.appendChild(input);
  return field;
}

function columnDialog(viewport: AddColumnViewport, mode: 'Add' | 'Edit' | 'Archive'): ComponentNode {
  const editing = mode === 'Edit';
  const title = editing ? '編輯欄位' : mode === 'Archive' ? '封存這個欄位？' : '新增欄位';
  const mobile = viewport === 'Mobile';
  const width = mobile ? 358 : 520;
  const padding = mobile ? 20 : 32;
  const contentWidth = width - padding * 2;
  const dialog = figma.createComponent();
  dialog.name = `Viewport=${viewport}`;
  dialog.description = viewport + ' · ' + title;
  dialog.layoutMode = 'VERTICAL';
  dialog.counterAxisSizingMode = 'FIXED';
  dialog.resize(width, 100);
  dialog.primaryAxisSizingMode = 'AUTO';
  setPadding(dialog, mobile ? 17 : 20, padding, mobile ? 28 : 20);
  setRadius(dialog, 'radius/lg');
  applyFill(dialog, 'bg/surface');
  dialog.effects = [{ type: 'DROP_SHADOW', color: { ...hex(colors['text/on-coral']), a: 0.24 }, offset: { x: 0, y: mobile ? 12 : 14 }, radius: mobile ? 24 : 44, visible: true, blendMode: 'NORMAL' }];

  const header = auto('Dialog header', 'HORIZONTAL');
  fixed(header, contentWidth, 44);
  header.primaryAxisAlignItems = 'SPACE_BETWEEN';
  header.counterAxisAlignItems = 'CENTER';
  header.appendChild(text('Title', title, mobile ? 'Heading / Auth Card' : 'Heading / H2'));
  header.appendChild(avatarIconButton('關閉對話框', CARD_ICONS.close, 44));
  dialog.appendChild(header);

  const divider = auto('Header separator', 'VERTICAL', { padding: [mobile ? 15 : 16, 0, 0] });
  divider.appendChild(avatarDivider(contentWidth));
  dialog.appendChild(divider);
  if (mode === 'Archive') {
    appendArchiveConfirmation(dialog, contentWidth, mobile);
    return dialog;
  }
  dialog.appendChild(columnNameField(contentWidth, mobile, editing));

  const colorField = auto('欄位顏色', 'VERTICAL', { gap: 5, padding: [20, 0, 0] });
  colorField.appendChild(text('Label', '欄位顏色', 'Label / Medium'));
  const palette = auto('Swatches', 'VERTICAL', { gap: 8 });
  const swatchesPerRow = mobile ? 2 : 4;
  for (let index = 0; index < addColumnColors.length; index += swatchesPerRow) {
    const row = auto('Swatch row', 'HORIZONTAL', { gap: 8 });
    for (const color of addColumnColors.slice(index, index + swatchesPerRow)) {
      const variant = componentVariant(addColumnSwatchName, `Viewport=${viewport}, Color=${color}, Selected=${color === (editing ? 'Amber' : 'Coral') ? 'Yes' : 'No'}`);
      if (!variant) throw new Error(`Missing ${viewport} ${color} column swatch.`);
      const option = variant.createInstance();
      option.name = color;
      if (editing && color === 'Amber') {
        applyFill(option, 'flow/review-soft');
        applyStroke(option, 'category/amber');
      }
      row.appendChild(option);
    }
    palette.appendChild(row);
  }
  colorField.appendChild(palette);
  dialog.appendChild(colorField);

  const footer = auto('Dialog actions', 'HORIZONTAL', { gap: 12, padding: [mobile ? 27 : 20, 0, 0] });
  footer.resize(contentWidth, 48);
  footer.primaryAxisSizingMode = 'FIXED';
  footer.counterAxisSizingMode = 'AUTO';
  footer.primaryAxisAlignItems = 'MAX';
  const outline = componentVariant('Button', 'Style=Outline');
  const primary = componentVariant('Button', 'Style=Primary');
  if (!outline || !primary) throw new Error('Board / Add Column requires the shared Outline and Primary buttons.');
  const cancel = outline.createInstance();
  cancel.name = '取消';
  fixed(cancel, mobile ? 96 : 72, mobile ? 48 : 44);
  cancel.paddingLeft = cancel.paddingRight = 12;
  applyStroke(cancel, 'border/strong');
  footer.appendChild(cancel);
  const submit = primary.createInstance();
  const action = editing ? '儲存變更' : '新增欄位';
  submit.name = mobile && !editing ? '新增欄位 / Disabled' : action;
  fixed(submit, mobile ? 210 : 96, mobile ? 48 : 44);
  submit.paddingLeft = submit.paddingRight = 12;
  overrideText(submit, 'Label', action);
  if (mobile && !editing) submit.fills = [{ ...solid(colors['action/primary']), opacity: 0.5 }];
  footer.appendChild(submit);
  dialog.appendChild(footer);
  return dialog;
}

function createAddColumnComponents(root: FrameNode, sharedSwatches?: ComponentSetNode): FrameNode {
  const group = auto('Board Add Column components', 'VERTICAL', { gap: 24 });
  tag(group, addColumnComponentsTag);
  root.appendChild(group);
  if (!sharedSwatches) {
    const swatches = addColumnViewports.flatMap((viewport) => addColumnColors.flatMap((color) =>
      [true, false].map((selected) => addColumnSwatch(viewport, color, selected)),
    ));
    componentSets[addColumnSwatchName] = componentSet(addColumnSwatchName, swatches, group);
  }
  const dialogs = addColumnViewports.map((viewport) => columnDialog(viewport, 'Add'));
  componentSets[addColumnDialogName] = componentSet(addColumnDialogName, dialogs, group);
  return group;
}

function columnBoardHeader(screen: FrameNode | ComponentNode, mobile: boolean): void {
  const inset = mobile ? 16 : 32;
  const header = auto('Board header', 'HORIZONTAL', { padding: [0, inset], fill: 'bg/dark' });
  fixed(header, screen.width, mobile ? 56 : 64);
  header.primaryAxisAlignItems = 'SPACE_BETWEEN';
  header.counterAxisAlignItems = 'CENTER';
  header.appendChild(recoveryLogo(true));
  const avatar = auto('Workspace avatar', 'HORIZONTAL', { fill: 'flow/active', radius: 'radius/full' });
  fixed(avatar, mobile ? 32 : 36, mobile ? 32 : 36);
  avatar.primaryAxisAlignItems = avatar.counterAxisAlignItems = 'CENTER';
  avatar.appendChild(text('Initial', 'J', 'Label / Medium'));
  header.appendChild(avatar);
  screen.appendChild(header);
}

function addColumnBoardContext(screen: FrameNode, mobile: boolean): void {
  columnBoardHeader(screen, mobile);
  const inset = mobile ? 16 : 32;
  const title = text('Board title', '產品開發看板', mobile ? 'Heading / Auth Card' : 'Heading / H2');
  screen.appendChild(title);
  title.x = inset;
  title.y = mobile ? 80 : 90;

  const columns = auto('Kanban columns', 'HORIZONTAL', { gap: 16 });
  screen.appendChild(columns);
  columns.x = mobile ? -106 : 32;
  columns.y = mobile ? 126 : 144;
  const columnData = [
    ['準備開始', '整理版本釋出清單', 'flow/ready'],
    ['正在進行', '補上手機版工作區測試', 'flow/active'],
    ['等待檢視', '確認驗證信文案', 'flow/review'],
    ['已完成', '頭像上傳驗收', 'flow/done'],
  ] as const;
  const plusPath = '<path d="M12 3v18M3 12h18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>';
  for (const [name, task, color] of mobile ? columnData.slice(-1) : columnData) {
    const width = mobile ? 288 : 280;
    const column = auto(name, 'VERTICAL', { gap: 16, padding: [16, 12], fill: 'bg/subtle', stroke: 'border/strong', radius: 'radius/lg' });
    fixed(column, width, mobile ? 620 : 568);
    const heading = auto('Column heading', 'HORIZONTAL', { gap: 12, padding: [0, 4] });
    heading.counterAxisAlignItems = 'CENTER';
    heading.appendChild(recoveryRectangle('Column color', 8, 24, color, 4));
    heading.appendChild(text('Name', name, 'Label / Medium'));
    column.appendChild(heading);
    const card = auto('Card', 'HORIZONTAL', { padding: [0, mobile ? 116 : 16], fill: 'bg/surface', radius: 'radius/md' });
    fixed(card, width - 24, 60);
    card.counterAxisAlignItems = 'CENTER';
    card.appendChild(text('Card title', task));
    column.appendChild(card);
    const addCard = auto('Add card', 'HORIZONTAL', { gap: 8, padding: [4, 0, 0, mobile ? 116 : 8] });
    addCard.counterAxisAlignItems = 'CENTER';
    addCard.appendChild(icon('Plus', plusPath, 16));
    addCard.appendChild(text('Label', '新增卡片', 'Body / Small', 'text/secondary'));
    column.appendChild(addCard);
    columns.appendChild(column);
  }
  const trigger = auto('Add column trigger', 'HORIZONTAL', { gap: 10, fill: 'bg/subtle', stroke: 'border/strong', radius: 'radius/md' });
  fixed(trigger, mobile ? 176 : 192, 48);
  trigger.primaryAxisAlignItems = trigger.counterAxisAlignItems = 'CENTER';
  trigger.dashPattern = [6, 6];
  trigger.appendChild(icon('Plus', plusPath, 16));
  trigger.appendChild(text('Label', '新增欄位', 'Label / Medium'));
  columns.appendChild(trigger);

  if (mobile) {
    const track = recoveryRectangle('Scroll track', 182, 4, 'border/strong', 2);
    const thumb = recoveryRectangle('Scroll thumb', 52, 4, 'text/secondary', 2);
    screen.appendChild(track);
    screen.appendChild(thumb);
    track.x = 104;
    thumb.x = 234;
    track.y = thumb.y = 772;
  }
}

function addColumnScreen(viewport: AddColumnViewport): FrameNode {
  const mobile = viewport === 'Mobile';
  const width = mobile ? 390 : 1440;
  const height = mobile ? 844 : 900;
  const screen = figma.createFrame();
  screen.name = `Board / Add Column / ${viewport} / ${width}×${height}`;
  screen.resize(width, height);
  screen.clipsContent = true;
  applyFill(screen, 'bg/canvas');
  tag(screen, 'screen');
  addColumnBoardContext(screen, mobile);
  const scrim = recoveryRectangle('Dialog scrim', width, height, 'text/on-coral', 0);
  scrim.opacity = 0.56;
  screen.appendChild(scrim);
  scrim.constraints = { horizontal: 'STRETCH', vertical: 'STRETCH' };
  const variant = componentVariant(addColumnDialogName, `Viewport=${viewport}`);
  if (!variant) throw new Error(`Missing ${viewport} add column dialog.`);
  const dialog = variant.createInstance();
  const expectedHeight = mobile ? 422 : 364;
  if (dialog.height !== expectedHeight) {
    screen.remove();
    dialog.remove();
    throw new Error(`Expected the ${viewport} add column dialog to be ${expectedHeight}px tall.`);
  }
  screen.appendChild(dialog);
  dialog.x = (width - dialog.width) / 2;
  dialog.y = (height - dialog.height) / 2;
  dialog.constraints = { horizontal: 'CENTER', vertical: 'CENTER' };
  return screen;
}

function addColumnSection(): FrameNode {
  const section = auto(`Section / ${addColumnSectionName}`, 'VERTICAL', { gap: 24 });
  tag(section, addColumnScreensTag);
  section.appendChild(text('Section title', addColumnSectionName, 'Heading / H2'));
  const row = auto('Desktop and Mobile', 'HORIZONTAL', { gap: 48 });
  section.appendChild(row);
  try {
    for (const viewport of addColumnViewports) row.appendChild(addColumnScreen(viewport));
  } catch (error) {
    section.remove();
    throw error;
  }
  return section;
}

async function generateAddColumnOnly(): Promise<FrameNode> {
  const screensRoot = await existingGeneratedRoot('03 · Screens', 'Flowboard Screens');
  const componentsRoot = await existingGeneratedRoot('02 · Components', 'Flowboard Components');
  if (!screensRoot || !componentsRoot) throw new Error('Open the Flowboard file with existing Screens and Components.');
  await hydrateComponentCache();
  await hydrateRecoveryTokens();
  await figma.setCurrentPageAsync(componentsRoot.parent as PageNode);
  const previousComponents = componentsRoot.children.find((child) => child.getPluginData(PLUGIN_KEY) === addColumnComponentsTag);
  const previousScreens = screensRoot.children.find((child) => child.getPluginData(PLUGIN_KEY) === addColumnScreensTag);
  // Preserve the main swatches referenced by both Add and Edit instances.
  const swatches = componentSets[addColumnSwatchName];
  const components = createAddColumnComponents(componentsRoot, swatches);
  await figma.setCurrentPageAsync(screensRoot.parent as PageNode);
  let section: FrameNode | undefined;
  try {
    section = addColumnSection();
    screensRoot.insertChild(previousScreens ? screensRoot.children.indexOf(previousScreens) : screensRoot.children.length, section);
  } catch (error) {
    section?.remove();
    await figma.setCurrentPageAsync(componentsRoot.parent as PageNode);
    components.remove();
    throw error;
  }
  previousScreens?.remove();
  await figma.setCurrentPageAsync(componentsRoot.parent as PageNode);
  if (swatches && swatches.parent === previousComponents) components.insertChild(0, swatches);
  previousComponents?.remove();
  await figma.setCurrentPageAsync(screensRoot.parent as PageNode);
  return section;
}

// Board v20. The SVGs define the visual states, not the layer hierarchy.
const managementTag = 'board-management';
const managementViews = ['Edit Column', 'Archive Column', 'Archived Columns', 'Archived Cards'] as const;
type ManagementView = typeof managementViews[number];
const managementSets = {
  action: 'Board Archive Action',
  row: 'Board Archive Row',
  sheet: 'Board Archive Sheet',
  edit: 'Board Edit Column Dialog',
  confirm: 'Board Archive Column Dialog',
  board: 'Board Management Context',
};
const managementIcons = {
  more: '<g><circle cx="3" cy="10" r="1.8" fill="currentColor"/><circle cx="10" cy="10" r="1.8" fill="currentColor"/><circle cx="17" cy="10" r="1.8" fill="currentColor"/></g>',
  grip: '<g><circle cx="2" cy="3" r="1.45" fill="currentColor"/><circle cx="2" cy="9" r="1.45" fill="currentColor"/><circle cx="2" cy="15" r="1.45" fill="currentColor"/><circle cx="8" cy="3" r="1.45" fill="currentColor"/><circle cx="8" cy="9" r="1.45" fill="currentColor"/><circle cx="8" cy="15" r="1.45" fill="currentColor"/></g>',
  archive: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><rect x="1.5" y="2.5" width="17" height="4.5" rx="1.2"/><path d="M3.3 7v9a1.5 1.5 0 0 0 1.5 1.5h10.4a1.5 1.5 0 0 0 1.5-1.5V7M8 11h4"/></g>',
  users: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><circle cx="7" cy="6" r="3.1"/><path d="M1.5 17v-1a4 4 0 0 1 4-4h3a4 4 0 0 1 4 4v1M13 3.2a3 3 0 0 1 0 5.7M15 12q3.5.5 3.5 5"/></g>',
  search: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><circle cx="8.5" cy="8.5" r="6.5"/><path d="m13.5 13.5 4.5 4.5"/></g>',
  restore: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M2.5 3.5v5h5M3 8a7.2 7.2 0 1 1 .8 6"/></g>',
  columns: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><rect x="2" y="2.5" width="16" height="15" rx="2.2"/><path d="M10 3v14"/></g>',
  cards: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><rect x="2" y="3.5" width="16" height="13" rx="2.2"/><path d="M5.5 8h9M5.5 12h4"/></g>',
  info: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><circle cx="10" cy="10" r="8"/><path d="M10 9v4.5M10 6.5v.1"/></g>',
};

function managementIcon(name: keyof typeof managementIcons, color = 'text/primary') {
  return icon(name, managementIcons[name], 20, color, '0 0 20 20');
}

function managementInstance(set: string, variant: string): InstanceNode {
  const component = componentVariant(set, variant);
  if (!component) throw new Error(`Missing component: ${set} / ${variant}`);
  return component.createInstance();
}

function managementRow(name: string, width: number, height: number, gap = 0) {
  const row = auto(name, 'HORIZONTAL', { gap });
  fixed(row, width, height);
  row.counterAxisAlignItems = 'CENTER';
  return row;
}

function managementComponent(name: string, width: number, height: number, direction: Direction = 'VERTICAL') {
  const main = figma.createComponent();
  main.name = name;
  main.layoutMode = direction;
  fixed(main, width, height);
  main.fills = [];
  return main;
}

function archiveMeta(name: string, value: string, color = 'text/secondary') {
  const meta = text(name, value, 'Body / Small', color);
  meta.fontSize = 13;
  meta.lineHeight = { unit: 'PIXELS', value: 20 };
  return meta;
}

const archiveActions = ['Archive', 'Restore', 'Blocked'] as const;

function archiveAction(view: AddColumnViewport, action: typeof archiveActions[number]) {
  const mobile = view === 'Mobile';
  const archive = action === 'Archive';
  const disabled = action === 'Blocked';
  const width = archive ? (mobile ? 210 : 120) : (mobile ? 84 : 92);
  const main = managementComponent(`Viewport=${view}, Action=${action}`, width, mobile && archive ? 48 : 44, 'HORIZONTAL');
  main.primaryAxisAlignItems = main.counterAxisAlignItems = 'CENTER';
  main.itemSpacing = 6;
  setRadius(main, 'radius/md');
  applyFill(main, archive ? 'feedback/danger' : disabled ? 'bg/subtle' : 'bg/surface');
  if (!archive) applyStroke(main, disabled ? 'border/default' : 'border/strong');
  const foreground = archive ? 'text/on-dark' : disabled ? 'text/tertiary' : 'text/primary';
  main.appendChild(managementIcon(archive ? 'archive' : 'restore', foreground));
  main.appendChild(text('Label', archive ? '封存欄位' : '還原', 'Label / Medium', foreground));
  return main;
}

function appendArchiveConfirmation(dialog: ComponentNode, width: number, mobile: boolean) {
  const view = mobile ? 'Mobile' : 'Desktop';
  dialog.paddingBottom = 24;
  const content = auto('封存範圍', 'VERTICAL', { padding: [19, 0, 0], gap: 16 });
  const summary = managementRow('Column summary', width, 60, 12);
  setPadding(summary, 0, 16);
  setRadius(summary, 'radius/md');
  applyFill(summary, 'bg/subtle');
  applyStroke(summary);
  summary.appendChild(recoveryRectangle('Column color', 7, 24, 'flow/review', 4));
  const title = text('Column name', '等待檢視', 'Label / Medium');
  title.fontSize = 16;
  summary.appendChild(title);
  title.layoutGrow = 1;
  summary.appendChild(managementIcon('cards', 'text/secondary'));
  summary.appendChild(text('Active card count', '3 張卡片', 'Label / Medium'));
  content.appendChild(summary);
  const hint = text('封存與還原說明', '這個欄位和裡面的卡片會一起從看板隱藏。\n之後可從「封存管理」還原整欄，' +
    (mobile ? '\n' : '') + '卡片會保留原本的順序。');
  hint.resize(width, 22);
  hint.textAutoResize = 'HEIGHT';
  hint.lineHeight = { unit: 'PIXELS', value: mobile ? 22 : 24 };
  content.appendChild(hint);
  dialog.appendChild(content);
  const footer = managementRow('Dialog actions', width, mobile ? 70 : 68, 12);
  footer.paddingTop = mobile ? 22 : 24;
  footer.primaryAxisAlignItems = 'MAX';
  const cancel = managementInstance('Button', 'Style=Outline');
  fixed(cancel, mobile ? 96 : 80, mobile ? 48 : 44);
  overrideText(cancel, 'Label', '取消');
  footer.appendChild(cancel);
  footer.appendChild(managementInstance(managementSets.action, `Viewport=${view}, Action=Archive`));
  dialog.appendChild(footer);
}

const archiveColumns = [
  ['等待檢視', 'flow/review', 3, '12/13 16:40'],
  ['待排程', 'flow/done', 5, '12/10 11:26'],
  ['需求討論', 'flow/active', 2, '12/08 15:30'],
  ['設計交付', 'flow/ready', 0, '12/05 09:48'],
  ['上線前檢查', 'flow/review', 4, '11/30 17:25'],
  ['使用者回饋', 'flow/active', 8, '11/26 14:20'],
] as const;
const archiveCards = [
  ['整理首頁回饋', 'flow/ready', '準備開始', '12/13 17:05', false],
  ['確認舊版邀請信樣式', 'flow/review', '等待檢視', '12/12 10:22', true],
  ['修正手機版選單間距', 'flow/done', '已完成', '12/10 14:26', false],
  ['更新新手教學截圖', 'flow/active', '正在進行', '12/08 09:30', false],
  ['補上空看板文案', 'flow/ready', '準備開始', '12/06 18:00', false],
] as const;

const archiveRowStates = ['Column', 'Card', 'Blocked'] as const;
function archiveRow(view: AddColumnViewport, state: typeof archiveRowStates[number]) {
  const mobile = view === 'Mobile';
  const width = mobile ? 350 : 440;
  const card = state !== 'Column';
  const blocked = state === 'Blocked';
  const height = card ? (mobile ? 104 : 112) : (mobile ? 94 : 100);
  const main = managementComponent(`Viewport=${view}, State=${state}`, width, height + (blocked ? 38 : 0));
  const row = managementRow('封存項目', width, height - (blocked ? 5 : 1), 12);
  main.appendChild(row);
  stretch(row);
  if (!card) row.appendChild(recoveryRectangle('Column color', 7, 42, 'flow/review', 4));
  const copy = auto('Details', 'VERTICAL', { gap: 5 });
  row.appendChild(copy);
  copy.layoutGrow = 1;
  const heading = auto('Title and count', 'HORIZONTAL', { gap: 12 });
  heading.counterAxisAlignItems = 'CENTER';
  const name = text('Title', card ? '整理首頁回饋' : '等待檢視', 'Label / Medium');
  name.fontSize = 16;
  name.lineHeight = { unit: 'PIXELS', value: 22 };
  heading.appendChild(name);
  if (!card) heading.appendChild(archiveMeta('Card count', '3 張卡片'));
  copy.appendChild(heading);
  if (card) {
    const origin = auto('原欄位', 'HORIZONTAL', { gap: 8 });
    origin.counterAxisAlignItems = 'CENTER';
    origin.appendChild(recoveryRectangle('Column color', 10, 10, blocked ? 'flow/review' : 'flow/ready', 5));
    origin.appendChild(archiveMeta('Column name', blocked ? '等待檢視' : '準備開始'));
    copy.appendChild(origin);
  }
  copy.appendChild(archiveMeta('Archived at', '封存於 2026/12/13 16:40'));
  row.appendChild(managementInstance(managementSets.action, `Viewport=${view}, Action=${blocked ? 'Blocked' : 'Restore'}`));
  if (blocked) {
    const note = managementRow('原欄位已封存', width, 34, 8);
    applyFill(note, 'flow/review-soft');
    setRadius(note, 'radius/sm');
    setPadding(note, 0, 10);
    note.appendChild(managementIcon('info', 'category/amber'));
    note.appendChild(archiveMeta('Guidance', '原欄位已封存，請先到「欄位」還原。', 'category/amber'));
    const notice = auto('Restore warning', 'VERTICAL', { padding: [0, 0, 8] });
    notice.appendChild(note);
    main.appendChild(notice);
  }
  main.appendChild(avatarDivider(width));
  return main;
}

function archiveSheet(view: AddColumnViewport, tab: 'Columns' | 'Cards') {
  const mobile = view === 'Mobile';
  const cards = tab === 'Cards';
  const width = mobile ? 350 : 440;
  const main = managementComponent(`Viewport=${view}, Tab=${tab}`, mobile ? 390 : 496, mobile ? 844 : 900);
  setPadding(main, mobile ? 20 : 26, mobile ? 20 : 28, 0);
  applyFill(main, 'bg/surface');
  const header = managementRow('Sheet header', width, 44);
  header.primaryAxisAlignItems = 'SPACE_BETWEEN';
  header.appendChild(text('Title', '封存管理', mobile ? 'Heading / Auth Card' : 'Heading / H2'));
  header.appendChild(avatarIconButton('關閉封存管理', CARD_ICONS.close, 44));
  main.appendChild(header);
  const tabs = managementRow('封存類型', width, mobile ? 65 : 67);
  tabs.paddingTop = mobile ? 12 : 14;
  for (const isCard of [false, true]) {
    const active = isCard === cards;
    const color = active ? 'text/primary' : 'text/secondary';
    const item = auto(isCard ? '卡片' : '欄位', 'VERTICAL');
    const target = managementRow('Tab', width / 2, 50, 9);
    target.primaryAxisAlignItems = 'CENTER';
    target.appendChild(managementIcon(isCard ? 'cards' : 'columns', color));
    const label = text('Label', item.name, active ? 'Label / Medium' : 'Body / Medium', color);
    label.fontSize = 15;
    target.appendChild(label);
    item.appendChild(target);
    item.appendChild(recoveryRectangle('Indicator', width / 2, 3, active ? 'action/primary' : 'border/default', 1));
    tabs.appendChild(item);
  }
  main.appendChild(tabs);
  const filters = auto('搜尋與還原說明', 'VERTICAL', { padding: [mobile ? 19 : 21, 0, 12], gap: mobile ? 13 : 15 });
  const search = managementRow('Search', width, 46, 10);
  setPadding(search, 0, 14);
  setRadius(search, 'radius/md');
  applyFill(search, 'bg/surface');
  applyStroke(search, 'border/strong');
  search.appendChild(managementIcon('search', 'text/secondary'));
  search.appendChild(text('Placeholder', cards ? '搜尋卡片標題' : '搜尋欄位名稱', 'Body / Medium', 'text/secondary'));
  filters.appendChild(search);
  filters.appendChild(archiveMeta('還原位置', cards ? '還原後，卡片會回到原欄位的最下方。' : '還原後，欄位會出現在看板最右側。'));
  main.appendChild(filters);
  main.appendChild(avatarDivider(width));
  const list = auto(cards ? '已封存卡片' : '已封存欄位', 'VERTICAL');
  main.appendChild(list);
  for (const entry of cards ? archiveCards : archiveColumns) {
    const [title, color, detail, time, blocked] = entry;
    const state = blocked ? 'Blocked' : cards ? 'Card' : 'Column';
    const row = managementInstance(managementSets.row, `Viewport=${view}, State=${state}`);
    row.name = title;
    overrideText(row, 'Title', title);
    overrideText(row, 'Archived at', '封存於 2026/' + time);
    if (typeof detail === 'number') overrideText(row, 'Card count', `${detail} 張卡片`);
    else overrideText(row, 'Column name', detail);
    const accent = row.findOne(node => node.type === 'RECTANGLE' && node.name === 'Column color');
    if (accent?.type === 'RECTANGLE') applyFill(accent, color);
    list.appendChild(row);
  }
  return main;
}

function managementBoard(view: AddColumnViewport, archived: boolean) {
  const mobile = view === 'Mobile';
  const board = managementComponent(`Viewport=${view}, Archived=${archived ? 'Yes' : 'No'}`, mobile ? 390 : 1440, mobile ? 844 : 900);
  board.clipsContent = true;
  applyFill(board, 'bg/canvas');
  columnBoardHeader(board, mobile);
  const content = auto('Board', 'VERTICAL', { padding: [mobile ? 18 : 26, mobile ? 16 : 32], gap: mobile ? 12 : 26 });
  board.appendChild(content);
  const heading = managementRow('Board heading', mobile ? 358 : 1376, 44, 12);
  const title = text('Title', '產品開發看板', mobile ? 'Heading / Auth Card' : 'Heading / H2');
  heading.appendChild(title);
  title.layoutGrow = 1;
  const actions = mobile ? (['more'] as const) : (['users', 'archive'] as const);
  for (const action of actions) {
    const button = managementRow(action === 'users' ? '專案成員' : action === 'archive' ? '封存管理' : '更多', mobile ? 44 : 120, 44, 10);
    button.primaryAxisAlignItems = 'CENTER';
    setRadius(button, 'radius/md');
    applyFill(button, 'bg/surface');
    applyStroke(button);
    button.appendChild(managementIcon(action));
    if (!mobile) button.appendChild(text('Label', button.name, 'Label / Medium'));
    heading.appendChild(button);
  }
  content.appendChild(heading);
  const columns = auto('Kanban columns', 'HORIZONTAL', { gap: 16 });
  content.appendChild(columns);
  const data = [
    ['準備開始', 'flow/ready', ['整理版本釋出清單', '規劃使用者訪談', '更新看板操作指南', '調整通知中心排序']],
    ['正在進行', 'flow/active', ['補上手機版工作區測試', '調整成員邀請流程']],
    ['等待檢視', 'flow/review', ['確認驗證信文案', '檢查登入頁版面', '測試頭像上傳']],
    ['已完成', 'flow/done', ['頭像上傳驗收', '修正新增專案圖示', '驗證看板即時同步']],
  ] as const;
  const plus = () => icon('Plus', '<path d="M12 3v18M3 12h18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>', 16);
  for (const [name, color, cards] of mobile ? data.slice(2) : data) {
    if (archived && name === '等待檢視') continue;
    const width = mobile ? 288 : 280;
    const column = auto(name, 'VERTICAL', { gap: 12, padding: [8, 12], fill: 'bg/subtle', radius: 'radius/lg', stroke: 'border/strong' });
    fixed(column, width, mobile ? 620 : 600);
    const header = managementRow('欄首', width - 24, 40, 10);
    header.appendChild(recoveryRectangle('Accent', 7, 24, color, 4));
    header.appendChild(managementIcon('grip', 'text/tertiary'));
    header.appendChild(text('Name', name, 'Label / Medium'));
    const count = archiveMeta('Count', String(cards.length));
    header.appendChild(count);
    count.layoutGrow = 1;
    header.appendChild(avatarIconButton('欄位選單', managementIcons.more, 40));
    column.appendChild(header);
    for (const task of cards) {
      const card = managementRow('Card', width - 24, 64);
      applyFill(card, 'bg/surface');
      setRadius(card, 'radius/md');
      applyStroke(card);
      const handle = managementRow('移動卡片', 44, 44);
      handle.paddingLeft = 16;
      handle.appendChild(managementIcon('grip', 'text/tertiary'));
      card.appendChild(handle);
      card.appendChild(text('Card title', task));
      column.appendChild(card);
    }
    const add = managementRow('新增卡片', width - 24, 44, 10);
    add.paddingLeft = 8;
    add.appendChild(plus());
    add.appendChild(archiveMeta('Label', '新增卡片'));
    column.appendChild(add);
    columns.appendChild(column);
  }
  if (mobile) {
    const track = auto('Scroll indicator', 'HORIZONTAL', { padding: [0, 36, 0, 94], radius: 'radius/full', fill: 'border/strong' });
    track.appendChild(recoveryRectangle('Thumb', 52, 4, 'text/secondary', 2));
    board.counterAxisAlignItems = 'CENTER';
    content.layoutAlign = 'STRETCH';
    board.appendChild(track);
  } else {
    const add = managementRow('新增欄位', 192, 48, 10);
    add.primaryAxisAlignItems = 'CENTER';
    applyFill(add, 'bg/subtle');
    applyStroke(add, 'border/strong');
    setRadius(add, 'radius/md');
    add.dashPattern = [6, 6];
    add.appendChild(plus());
    add.appendChild(text('Label', '新增欄位', 'Label / Medium'));
    columns.appendChild(add);
  }
  return board;
}

function createManagementComponents(root: FrameNode) {
  const group = auto('Board Management components', 'VERTICAL', { gap: 32 });
  tag(group, managementTag);
  root.appendChild(group);
  const register = (name: string, variants: ComponentNode[]) => {
    componentSets[name] = componentSet(name, variants, group);
  };
  try {
    register(managementSets.action, addColumnViewports.flatMap(view => archiveActions.map(action => archiveAction(view, action))));
    register(managementSets.row, addColumnViewports.flatMap(view => archiveRowStates.map(state => archiveRow(view, state))));
    register(managementSets.edit, addColumnViewports.map(view => columnDialog(view, 'Edit')));
    register(managementSets.confirm, addColumnViewports.map(view => columnDialog(view, 'Archive')));
    register(managementSets.sheet, addColumnViewports.flatMap(view => [archiveSheet(view, 'Columns'), archiveSheet(view, 'Cards')]));
    register(managementSets.board, [managementBoard('Desktop', false), managementBoard('Mobile', false), managementBoard('Desktop', true)]);
    return group;
  } catch (error) {
    group.remove();
    throw error;
  }
}

function managementScreen(parent: FrameNode, kind: ManagementView, view: AddColumnViewport) {
  const mobile = view === 'Mobile';
  const width = mobile ? 390 : 1440;
  const height = mobile ? 844 : 900;
  const sheet = kind === 'Archived Cards' || kind === 'Archived Columns';
  const edit = kind === 'Edit Column';
  const screen = auto(`Board / ${kind} / ${view} / ${width}×${height}`, 'VERTICAL', { fill: 'bg/canvas' });
  parent.appendChild(screen);
  fixed(screen, width, height);
  screen.clipsContent = true;
  tag(screen, 'screen');
  const viewport = `Viewport=${view}`;
  if (!mobile || !sheet) {
    screen.appendChild(managementInstance(managementSets.board, `${viewport}, Archived=${sheet ? 'Yes' : 'No'}`));
    const scrim = recoveryRectangle('Scrim', width, height, 'text/on-coral', 0);
    scrim.opacity = 0.56;
    screen.appendChild(scrim);
    scrim.layoutPositioning = 'ABSOLUTE';
    scrim.x = scrim.y = 0;
    scrim.constraints = { horizontal: 'STRETCH', vertical: 'STRETCH' };
  }
  const surface = sheet
    ? managementInstance(managementSets.sheet, `${viewport}, Tab=${kind === 'Archived Cards' ? 'Cards' : 'Columns'}`)
    : managementInstance(edit ? managementSets.edit : managementSets.confirm, viewport);
  screen.appendChild(surface);
  surface.layoutPositioning = 'ABSOLUTE';
  surface.x = sheet ? width - surface.width : (width - surface.width) / 2;
  surface.y = (height - surface.height) / 2;
  surface.constraints = sheet
    ? { horizontal: mobile ? 'STRETCH' : 'MAX', vertical: 'STRETCH' }
    : { horizontal: 'CENTER', vertical: 'CENTER' };
  const expectedWidth = sheet ? (mobile ? 390 : 496) : (mobile ? 358 : 520);
  const expectedHeight = sheet ? height : edit ? (mobile ? 422 : 364) : (mobile ? 332 : 316);
  if (surface.width !== expectedWidth || surface.height !== expectedHeight) {
    throw new Error(`${screen.name}: expected ${expectedWidth}×${expectedHeight}, got ${surface.width}×${surface.height}`);
  }
}

function managementSection() {
  const section = auto('Section / Board / Column Management', 'VERTICAL', { gap: 48 });
  tag(section, managementTag);
  try {
    for (const kind of managementViews) {
      const pair = auto(`Board / ${kind}`, 'VERTICAL', { gap: 24 });
      section.appendChild(pair);
      pair.appendChild(text('Section title', pair.name, 'Heading / H2'));
      const row = auto('Desktop and Mobile', 'HORIZONTAL', { gap: 48 });
      pair.appendChild(row);
      for (const view of addColumnViewports) managementScreen(row, kind, view);
    }
    return section;
  } catch (error) {
    section.remove();
    throw error;
  }
}

async function generateManagementOnly() {
  const screens = await existingGeneratedRoot('03 · Screens', 'Flowboard Screens');
  const components = await existingGeneratedRoot('02 · Components', 'Flowboard Components');
  if (!screens || !components) throw new Error('請開啟已有 Components 和 Screens 的 Flowboard 設計檔。');
  await hydrateComponentCache();
  await hydrateRecoveryTokens();
  if (!componentSets.Button) throw new Error('找不到 Flowboard 的 Button 元件。');
  if (!componentSets[addColumnSwatchName]) createAddColumnComponents(components);
  const previousComponents = components.children.filter(child => child.getPluginData(PLUGIN_KEY) === managementTag);
  const previousScreens = screens.children.filter(child => child.getPluginData(PLUGIN_KEY) === managementTag);
  const next = createManagementComponents(components);
  let section: FrameNode | undefined;
  try {
    await figma.setCurrentPageAsync(screens.parent as PageNode);
    section = managementSection();
    screens.appendChild(section);
    const frames = section.findAll(node => node.getPluginData(PLUGIN_KEY) === 'screen');
    if (frames.length !== 8) throw new Error(`Expected 8 screens, found ${frames.length}.`);
  } catch (error) {
    section?.remove();
    await figma.setCurrentPageAsync(components.parent as PageNode);
    next.remove();
    throw error;
  }
  previousScreens.forEach(child => child.remove());
  await figma.setCurrentPageAsync(components.parent as PageNode);
  previousComponents.forEach(child => child.remove());
  await figma.setCurrentPageAsync(screens.parent as PageNode);
  figma.currentPage.selection = [section];
  return section;
}

async function buildScreens(): Promise<FrameNode> {
  const generatedPageNames = [
    '03 · Auth · Login · Desktop', '04 · Auth · Login · Mobile', '05 · Auth · Signup · Desktop', '06 · Auth · Signup · Mobile',
    '07 · Workspace · Desktop', '08 · Workspace · Tablet', '09 · Workspace · Mobile', '10 · Board · Desktop',
    '11 · Board · Tablet', '12 · Board · Mobile', '13 · Create Card · Desktop', '14 · Create Card · Mobile',
    '15 · Card Detail · Desktop', '16 · Card Detail · Mobile', '17 · Board · Drag States', '18 · Board · System States',
  ];

  let targetPage = figma.root.children.find((page) => page.name === '03 · Screens');
  const migrationPage = figma.root.children.find((page) => page.name === '03 · Auth · Login · Desktop');
  if (!targetPage && migrationPage && migrationPage.children.every((child) => child.getPluginData(PLUGIN_KEY) === GENERATED_ROOT)) {
    migrationPage.children.forEach((child) => child.remove());
    migrationPage.name = '03 · Screens';
    targetPage = migrationPage;
  }

  for (const pageName of generatedPageNames) {
    const page = figma.root.children.find((candidate) => candidate.name === pageName);
    if (!page || page === targetPage) continue;
    page.children.filter((child) => child.getPluginData(PLUGIN_KEY) === GENERATED_ROOT).forEach((child) => child.remove());
    if (page.children.length === 0) page.remove();
  }

  const root = await preparePage('03 · Screens', 'Flowboard Screens');
  root.layoutMode = 'VERTICAL'; root.itemSpacing = 80; setPadding(root, 40); applyFill(root, 'bg/auth');
  root.appendChild(text('Title', 'Flowboard Screens', 'Heading / H1'));
  root.appendChild(text('Description', '每個 SVG 對應一個 Screen Frame；Desktop、Tablet、Mobile 在同一 Figma Page 依功能分區。', 'Body / Large', 'text/secondary'));

  const groups: Array<{ name: string; screens: Array<() => FrameNode> }> = [
    { name: 'Auth / Login', screens: [() => authScreen('Login'), () => mobileAuthScreen('Login')] },
    { name: 'Auth / Signup', screens: [() => authScreen('Signup'), () => mobileAuthScreen('Signup')] },
    { name: 'Auth / Email Verification', screens: [
      () => emailVerificationScreen('Ready'),
      () => emailVerificationScreen('Cooldown'),
      () => emailVerificationScreen('Loading'),
      () => emailVerificationScreen('Success'),
    ] },
    { name: 'Account / Avatar Settings', screens: avatarSettingsScreenFactories() },
    { name: 'Workspace Project Overview', screens: [workspaceProjectOverviewDesktopScreen, workspaceProjectOverviewTabletScreen, workspaceProjectOverviewMobileScreen] },
    { name: 'Workspace Invite', screens: [() => workspaceInviteDialogScreen(false), () => workspaceInviteDialogScreen(true)] },
    { name: 'Project Add Member', screens: [() => projectAddMemberDialogScreen(false), () => projectAddMemberDialogScreen(true), projectAddMemberStatesScreen] },
    { name: 'Notifications', screens: [() => notificationDropdownScreen(false), () => notificationDropdownScreen(true), notificationDropdownStatesScreen, notificationReadActionsStatesScreen, notificationItemInteractionsScreen] },
    { name: 'Workspace Invitation Detail Dialog', screens: [() => workspaceInvitationDetailDialogScreen(false), () => workspaceInvitationDetailDialogScreen(true), workspaceInvitationDetailDialogStatesScreen] },
    { name: 'Project Member Added Notification Detail', screens: [() => projectMemberAddedNotificationDetailScreen(false), () => projectMemberAddedNotificationDetailScreen(true)] },
    { name: 'Board', screens: [boardScreen, boardTabletScreen, mobileBoardScreen] },
    { name: 'Create Card', screens: [fullCreateCardDialog, responsiveDialogScreen] },
    { name: 'Card Detail', screens: [() => cardDetailScreen(false), () => cardDetailScreen(true)] },
    { name: 'Board States', screens: [dragStatesScreen, operationalStatesScreen] },
    { name: 'Board / Phase A Cards', screens: boardPhaseAScreenFactories() },
    { name: 'Board / Phase A+ Category & Labels', screens: boardPhaseAPlusScreenFactories() },
  ];

  for (const group of groups) {
    postStatus(`Creating ${group.name}…`);
    const section = auto(`Section / ${group.name}`, 'VERTICAL', { gap: 24 });
    if (group.name === 'Auth / Email Verification') tag(section, 'email-verification-screens');
    if (group.name === 'Account / Avatar Settings') tag(section, 'avatar-settings-screens');
    if (group.name === 'Board / Phase A Cards') tag(section, 'board-phase-a-screens');
    if (group.name === 'Board / Phase A+ Category & Labels') tag(section, 'board-phase-a-plus-screens');
    section.appendChild(text('Section title', group.name, 'Heading / H2'));
    const row = auto(`Screens / ${group.name}`, 'HORIZONTAL', { gap: 48 });
    group.screens.forEach((create) => { const screen = create(); tag(screen, 'screen'); row.appendChild(screen); });
    section.appendChild(row); root.appendChild(section);
    if (group.name === 'Auth / Email Verification') root.appendChild(passwordRecoverySection());
  }
  root.appendChild(addColumnSection());
  root.appendChild(managementSection());
  return root;
}

async function generate(action: GeneratorAction): Promise<void> {
  await ensureFonts();
  if (action === 'board-management') {
    postStatus('正在產生欄位編輯、封存確認與封存管理…');
    const section = await generateManagementOnly();
    figma.viewport.scrollAndZoomIntoView([section]);
    postStatus(`8/8 畫面尺寸檢查通過 · 6 組元件 · ${resolvedFonts.regular.family} · ${section.id}`);
    figma.notify('已完成 4 組桌面與手機設計稿。');
    return;
  }
  if (action === 'board-add-column') {
    postStatus('Creating native Add Column components and screens…');
    const section = await generateAddColumnOnly();
    figma.viewport.scrollAndZoomIntoView([section]);
    postStatus('Completed: Board / Add Column · Desktop + Mobile.');
    figma.notify('新增欄位的桌面與手機設計稿已完成。', { timeout: 5000 });
    return;
  }
  if (action === 'password-recovery') {
    postStatus('Creating Password Recovery components and eight screens…');
    const section = await generatePasswordRecoveryOnly();
    figma.viewport.scrollAndZoomIntoView([section]);
    postStatus('Verified: Password Recovery · 6 desktop + 2 mobile screens.');
    figma.notify('Password Recovery: all eight screens are ready.', { timeout: 5000 });
    return;
  }
  if (action === 'email-verification') {
    postStatus('Updating Email Verification components and screens…');
    const result = await generateEmailVerificationOnly();
    await figma.setCurrentPageAsync(result.parent as PageNode);
    figma.viewport.scrollAndZoomIntoView([result.children.find((child) => child.getPluginData(PLUGIN_KEY) === 'email-verification-screens') as SceneNode]);
    postStatus('Completed: Email Verification components and four desktop screens.');
    figma.notify('Flowboard Email Verification design is ready.', { timeout: 3000 });
    return;
  }
  if (action === 'avatar-settings') {
    postStatus('Updating Avatar Settings components and screens…');
    const result = await generateAvatarSettingsOnly();
    await figma.setCurrentPageAsync(result.parent as PageNode);
    figma.viewport.scrollAndZoomIntoView([result.children.find((child) => child.getPluginData(PLUGIN_KEY) === 'avatar-settings-screens') as SceneNode]);
    postStatus('Completed: Avatar Settings components, desktop/mobile dialog, states and entry spec.');
    figma.notify('Flowboard Avatar Settings design is ready.', { timeout: 3000 });
    return;
  }
  if (action === 'board-phase-a') {
    postStatus('Updating Board phase A card components and screens…');
    const result = await generateBoardPhaseAOnly();
    await figma.setCurrentPageAsync(result.parent as PageNode);
    figma.viewport.scrollAndZoomIntoView([result.children.find((child) => child.getPluginData(PLUGIN_KEY) === 'board-phase-a-screens') as SceneNode]);
    postStatus('Completed: Board phase A card components, create/detail dialogs and states spec.');
    figma.notify('Flowboard Board phase A card design is ready.', { timeout: 3000 });
    return;
  }
  if (action === 'board-phase-a-plus') {
    postStatus('Updating Board phase A+ category and label components and screens…');
    const result = await generateBoardPhaseAPlusOnly();
    await figma.setCurrentPageAsync(result.parent as PageNode);
    figma.viewport.scrollAndZoomIntoView([result.children.find((child) => child.getPluginData(PLUGIN_KEY) === 'board-phase-a-plus-screens') as SceneNode]);
    postStatus('Completed: Board phase A+ category/label components, card dialog and states spec.');
    figma.notify('Flowboard Board phase A+ design is ready.', { timeout: 3000 });
    return;
  }
  let result: FrameNode | undefined;
  if (action === 'components' || action === 'screens') {
    postStatus('Preparing foundations…');
    await buildFoundations();
  }
  if (action === 'all' || action === 'foundations') {
    postStatus('1/3 Creating foundations…');
    result = await buildFoundations();
  }
  if (action === 'all' || action === 'components') {
    postStatus(action === 'all' ? '2/3 Creating components…' : 'Creating components…');
    result = await buildComponents(action === 'all');
  }
  if (action === 'all' || action === 'screens') {
    postStatus(action === 'all' ? '3/3 Building screens…' : 'Building screens…');
    await hydrateComponentCache();
    if (!componentSets['Task Card'] || !componentSets['Project Card'] || !componentSets['Project Member Candidate'] || !componentSets['Project Role Option'] || !componentSets['Project Add Member Dialog'] || !componentSets['Notification Read Action'] || !componentSets['Notification Dropdown'] || !componentSets['Workspace Invitation Detail Dialog'] || !componentSets['Project Member Added Notification Detail Dialog'] || !standaloneComponents['Selected Project Members'] || !standaloneComponents['Workspace Invite Dialog / Desktop'] || !componentSets['Avatar Settings Dialog'] || !standaloneComponents['User Menu'] || !componentSets['Card Dialog'] || !standaloneComponents['Archive Card Confirm'] || !componentSets['Card Dialog A+'] || !standaloneComponents['Label Suggestions']) await buildComponents();
    if (!localComponent(recoveryBrandName) || !componentSets[recoveryStatusName]) {
      const componentsRoot = await existingGeneratedRoot('02 · Components', 'Flowboard Components');
      if (!componentsRoot) throw new Error('Existing Flowboard Components are required.');
      createPasswordRecoveryComponents(componentsRoot);
    }
    if (!componentSets[addColumnSwatchName] || !componentSets[addColumnDialogName]) {
      const componentsRoot = await existingGeneratedRoot('02 · Components', 'Flowboard Components');
      if (!componentsRoot) throw new Error('Existing Flowboard Components are required.');
      createAddColumnComponents(componentsRoot);
    }
    if (Object.values(managementSets).some(name => !componentSets[name])) {
      const componentsRoot = await existingGeneratedRoot('02 · Components', 'Flowboard Components');
      if (!componentsRoot) throw new Error('Existing Flowboard Components are required.');
      createManagementComponents(componentsRoot);
    }
    result = await buildScreens();
  }
  if (result) {
    await figma.setCurrentPageAsync(result.parent as PageNode);
    figma.viewport.scrollAndZoomIntoView([result]);
  }
  postStatus(`Completed: ${action === 'all' ? 'Foundations, Components and Screens' : action}.`);
  figma.notify('Flowboard native design is ready.', { timeout: 3000 });
}

figma.showUI(__html__, { width: 360, height: 420, title: 'Flowboard Design Generator' });

figma.ui.onmessage = async (message: { type: string; action?: GeneratorAction }) => {
  if (message.type !== 'generate' || !message.action) return;
  try {
    await generate(message.action);
  } catch (error) {
    const messageText = error instanceof Error ? error.message : String(error);
    postStatus(`Generation stopped: ${messageText}`);
    figma.notify(`Flowboard generator: ${messageText}`, { error: true, timeout: 6000 });
  }
};
