/**
 * Cloned from Shade-DS components/Core/Button.tsx, MIT, Shifat Masud
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * STARFALL ADAPTATION NOTE:
 * - Imports adapted to ./sub-components/* and ./sub-components/theme-shim (dark tokens).
 * - soundService: exact Shade-DS services/soundService.ts at ../../services/soundService;
 *   playSound('success' | 'tick' | 'whisper') calls restored verbatim.
 * - Named export `Button` added alongside default export. Zero overrides
 *   (Shifat 2026-12-30): configure props only, pill always, borderless.
 *   and `ReturnType<typeof setTimeout>` replaces `NodeJS.Timeout` for browser tsconfig compatibility.
 * - Inline `width: '100%'` removed from `baseStyles` so buttons default to intrinsic `auto` width
 *   (fit content) instead of overriding CSS classes (`.btn-auto`, `.composer-btn`,
 *   `.composer-btn-talk`, `.panel-close`, `.menu-btn`, `.composer-add`, `.settings-back`,
 *   `.rail-btn`); caller `style.width` still takes precedence via `...style`.
 *
 * CORE RESTRUCTURE NOTE:
 * This is a pure, generic, production-ready "base" UI Button. It is 100% portable for other react projects.
 * It intentionally lacks the heavy orchestration of our custom design playground (3D space offsets, dynamic audio triggers).
 * To undo: replace its entire contents with /components/staged/Button.tsx.
 */
import React from 'react';
import { motion, useMotionValue, useReducedMotion } from 'framer-motion';
import { gentleSpring } from '../../motion';
import { useTheme } from './sub-components/theme-shim';
import { playSound } from '../../services/soundService';
import StateLayer from './sub-components/StateLayer';
import RippleLayer from './sub-components/RippleLayer';
import SuccessLayer from './sub-components/SuccessLayer';
import { SwapText } from './SwapText';

export type ButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'outline' | 'destructive';
export type ButtonSize = 'S' | 'M' | 'L';

export interface ButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'style'> {
  /** Configure only (Shifat 2026-12-30): no overrides — no custom
   *  radius/fill/color, no style/className, no motion props. Pill
   *  Radius.Full always, true borderless, gentle spring internal. */
  variant?: ButtonVariant;
  size?: ButtonSize;
  label?: string;
  successLabel?: string;
  icon?: React.ReactNode;
  tone?: 'default' | 'muted' | 'success' | 'accent';
  selected?: boolean;
  fullWidth?: boolean;
  align?: 'center' | 'start';
  inset?: 'none' | 'start';
  motion?: 'default' | 'none';
  disabled?: boolean;
  /** With enableSuccess, return false (or a promise resolving false,
   *  or rejecting) when the work did not succeed: the success label
   *  waits for the promise to settle and never shows on failure.
   *  A plain void return keeps the immediate success flash. */
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => unknown;
  enableSuccess?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({
  variant = 'primary',
  size = 'M',
  label,
  successLabel,
  icon,
  tone = 'default',
  selected = false,
  fullWidth = false,
  align = 'center',
  inset = 'none',
  motion: motionMode = 'default',
  disabled = false,
  onClick,
  children,
  type = 'button',
  enableSuccess = false,
  ...rest
}, ref) => {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const localRef = React.useRef<HTMLButtonElement>(null);

  React.useImperativeHandle(ref, () => localRef.current!);

  const [isSuccess, setIsSuccess] = React.useState(false);
  const [isTouchPress, setIsTouchPress] = React.useState(false);
  const [isClicking, setIsClicking] = React.useState(false);
  const successTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const successPendingRef = React.useRef(false);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.pointerType === 'touch') {
      setIsTouchPress(true);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'touch') {
      setIsTouchPress(false);
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'touch') {
      setIsTouchPress(false);
    }
  };

  const showSuccess = () => {
    setIsSuccess(true);
    playSound('success');
    if (successTimeoutRef.current) clearTimeout(successTimeoutRef.current);
    successTimeoutRef.current = setTimeout(() => setIsSuccess(false), 2000);
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (disabled) return;
    // One async success action at a time: a second tap while the
    // first is still settling must not double-run the work.
    if (enableSuccess && successPendingRef.current) return;

    setIsClicking(true);
    setIsTouchPress(false);
    setTimeout(() => setIsClicking(false), 200);

    if (!enableSuccess) {
      if (isSuccess) return;
      playSound('tick');
      if (onClick) onClick(e);
      return;
    }

    // Success is claimed only after the work settles truthfully:
    // Saved/Added/Copied must never flash before the promise
    // resolves, and never when it resolves false or rejects
    // (refused memory, unparseable schedule, rejected key,
    // denied clipboard). Sync void handlers keep the old flash.
    const result = onClick ? onClick(e) : undefined;
    if (result === false) return;
    const thenable = result as { then?: unknown } | null;
    if (thenable && typeof thenable.then === 'function') {
      successPendingRef.current = true;
      (result as Promise<unknown>).then(
        (value) => { if (value !== false) showSuccess(); },
        () => { /* failure: no success claim; caller shows why */ },
      ).finally(() => { successPendingRef.current = false; });
      return;
    }
    showSuccess();
  };

  React.useEffect(() => {
    return () => {
      if (successTimeoutRef.current) clearTimeout(successTimeoutRef.current);
    };
  }, []);

  // Simple, elegant motion value handler for blank states
  const useResolvedMotionValue = (prop: any, fallback: string): any => {
    const isMV = prop && typeof prop === 'object' && 'get' in prop && 'on' in prop;
    const resolvedMV = useMotionValue(isMV ? (prop.get() || fallback) : (prop || fallback));
    
    React.useEffect(() => {
      const updateValue = () => {
        const currentVal = isMV ? prop.get() : prop;
        resolvedMV.set(currentVal || fallback);
      };
      
      updateValue();
      
      if (isMV) {
        const unsubscribe = prop.on("change", (v: any) => {
          resolvedMV.set(v || fallback);
        });
        return unsubscribe;
      }
    }, [prop, isMV, fallback]);

    return resolvedMV;
  };

  const fallbackBg = variant === 'primary' 
    ? theme.Color.Accent.Surface['1'] 
    : (variant === 'destructive' 
       ? theme.Color.Error.Surface['1'] 
       : (variant === 'secondary' ? theme.Color.Base.Surface['3'] : selected ? theme.Color.Base.Surface['2'] : 'transparent'));

  const fallbackColor = variant === 'primary' 
    ? theme.Color.Accent.Content['1'] 
    : (variant === 'destructive' 
       ? theme.Color.Error.Content['1'] 
       : theme.Color.Base.Content['1']);

  const toneColor = tone === 'muted' ? theme.Color.Base.Content['2']
    : tone === 'success' ? theme.Color.Success.Content['1']
    : tone === 'accent' ? theme.Color.Accent.Content['1'] : fallbackColor;
  const resolvedFill = useResolvedMotionValue(undefined, fallbackBg);
  const resolvedColor = useResolvedMotionValue(undefined, toneColor);

  const getButtonShadow = () => {
    // Standardize to 2 layers to prevent transition "snapping"
    const emptyShadow = '0 0 0 transparent';
    
    // No success glow (Shifat 2026-12-22): the 24px halo clipped at
    // accordion/scroller edges. SuccessLayer fill + check carry it.

    switch (variant) {
      case 'primary':
        return `${theme.effects['Effect.Shadow.Drop.1']}, ${emptyShadow}`;
      case 'destructive':
        return `${emptyShadow}, ${emptyShadow}`;
      case 'outline':
      case 'secondary':
      case 'tertiary':
      default:
        return `${emptyShadow}, ${emptyShadow}`;
    }
  };

  const getVariantStyles = () => {
    switch (variant) {
      case 'primary':
        return {
          background: resolvedFill,
          color: resolvedColor,
          border: 'none',
        };
      case 'secondary':
        return {
          background: resolvedFill,
          color: resolvedColor,
          border: 'none',
        };
      case 'outline':
        return {
          background: resolvedFill,
          color: resolvedColor,
          border: 'none',
        };
      case 'destructive':
        return {
          background: resolvedFill,
          color: resolvedColor,
          border: 'none',
        };
      case 'tertiary':
      default:
        return {
          background: resolvedFill,
          color: resolvedColor,
          border: 'none',
        };
    }
  };

  // Icon-only buttons (e.g. Talk 56px circle, menu/back/close/add/send 44px) must not receive
  // horizontal pill padding under border-box sizing, or their icon gets crushed to a few px.
  // But a lone text component is NOT an icon (Shifat 2026-12-30:
  // "Tertiary button like always on must have necessary padding like
  // all buttons"): LabelSlot (active/candidates) and SwapText (text)
  // measured padding 0 while every sibling button carried 12px/24px.
  // Text anywhere inside the single child — string children or the
  // text/active/label props — means full size padding, every variant.
  const childHasText = (node: React.ReactNode): boolean => {
    if (typeof node === 'string' || typeof node === 'number') return String(node).trim().length > 0;
    if (Array.isArray(node)) return node.some(childHasText);
    if (!React.isValidElement(node)) return false;
    const props = node.props as Record<string, unknown>;
    if (typeof props.text === 'string' || typeof props.active === 'string' || typeof props.label === 'string') return true;
    return childHasText(props.children as React.ReactNode);
  };
  const isIconOnly =
    !label &&
    ((Boolean(icon) && !children) ||
      (React.Children.count(children) === 1 &&
        React.isValidElement(children) &&
        children.type !== 'span' &&
        children.type !== 'div' &&
        children.type !== React.Fragment &&
        !childHasText(children)));

  // Min-size + auto (Shifat 2026-12-28): Height tokens are MINIMUMS only.
  // width/height stay auto so long labels, icon+label and large text grow
  // the button instead of being cut off by fixed height + nowrap + hidden.
  const getSizeStyles = () => {
    const pad = (y: string, x: string) => (isIconOnly ? 0 : `${y} ${x}`);
    switch (size) {
      case 'S': return { minHeight: theme.space['Space.5XL'], minWidth: theme.space['Space.5XL'], padding: pad(theme.space['Space.S'], theme.space['Space.L']), ...theme.Type.Readable.Label.S };
      case 'L': return { minHeight: theme.height['Height.L'], minWidth: theme.height['Height.L'], padding: pad(theme.space['Space.L'], theme.space['Space.2XL']), ...theme.Type.Readable.Label.L };
      case 'M':
      default: return { minHeight: theme.space['Space.5XL'], minWidth: theme.space['Space.5XL'], padding: pad(theme.space['Space.M'], theme.space['Space.XL']), ...theme.Type.Readable.Label.M };
    }
  };

  const baseStyles: React.CSSProperties = {
    position: 'relative',
    display: 'inline-flex',
    width: fullWidth ? '100%' : 'auto',
    flex: 'none',
    alignSelf: align === 'start' ? 'flex-start' : undefined,
    marginLeft: inset === 'start' ? `calc(-1 * ${theme.space['Space.M']})` : undefined,
    height: 'auto',
    maxWidth: '100%',
    boxSizing: 'border-box',
    textAlign: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.space['Space.S'],
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? theme.opacity['Opacity.Disabled'] : 1,
    // Overflow visible (2026-12-30 clipping hunt): inner layers
    // carry their own radius clip; root must not clip focus/glow.
    overflow: 'visible',
    userSelect: 'none',
    boxShadow: getButtonShadow(),
    isolation: 'isolate',
    // GESTURE LOCKUP FIX: Keep pointerEvents as 'auto' during success to allow the browser and Framer Motion to receive pointerup/mouseup events, preventing UI freeze.
    pointerEvents: 'auto',
    ...getSizeStyles(),
    ...getVariantStyles(),
  };

  const renderIcon = (iconProp: React.ReactNode) => {
    if (!iconProp) return null;
    if (typeof iconProp === 'string') {
      let iconClass = iconProp;
      if (!iconClass.startsWith('ph-')) {
        iconClass = `ph-${iconClass.toLowerCase()}`;
      }
      if (!iconClass.includes('ph-bold')) {
        iconClass = `ph-bold ${iconClass}`;
      }
      return <i className={iconClass} style={{ fontSize: '1.20em' }} />;
    }
    return iconProp;
  };

  const resolvedRadius = theme.radius['Radius.Full'];

  return (
    <motion.button
      layout
      ref={localRef}
      style={{
        ...baseStyles,
        borderRadius: resolvedRadius,
        background: 'transparent', // We'll use a layered background for the mask slide
      }}
      disabled={disabled}
      type={type}
      whileHover={disabled || reducedMotion || motionMode === 'none' ? undefined : { scale: 1.02, y: -1 }}
      whileTap={disabled || reducedMotion || motionMode === 'none' ? undefined : { scale: 0.95, y: 1 }}
      animate={
        reducedMotion
          ? { scale: 1, y: 0, boxShadow: getButtonShadow() }
          : {
              scale: isClicking ? 0.95 : (isTouchPress ? 1.05 : 1),
              y: isClicking ? 1 : (isTouchPress ? -2 : 0),
              boxShadow: getButtonShadow(),
            }
      }
      transition={reducedMotion ? { duration: 0 } : gentleSpring}
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerEnter={(e) => { if (!disabled && e.pointerType !== 'touch') playSound('whisper', 0.5); }}
      data-success={isSuccess ? "true" : "false"}
      {...(rest as any)}
    >
      {/* Background Layers for Mask Slide */}
      <motion.div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 'inherit',
          background: fallbackBg,
          zIndex: -2,
        }}
      />
      <motion.div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 'inherit',
          background: resolvedFill,
          zIndex: -1,
        }}
      />

      {/* True borderless (Shifat 2026-12-30): no border layer, destructive included. */}

      {/* Content Container - Rendered with zero-layout-shift preservation */}
      <motion.div layout="position" style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', minWidth: 0, maxWidth: '100%' }}>
        {/* Default Content (Always in flow, determines button size) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: theme.space['Space.S'],
            minWidth: 0,
            maxWidth: '100%',
            flexWrap: 'wrap',
            overflowWrap: 'anywhere',
            zIndex: 1,
            pointerEvents: 'auto',
          }}
        >
          {icon && renderIcon(icon)}
          {/* Text swap masked slide up (Shifat 2026-12-30): string
              labels slide through SwapText's mask; node children
              (icons, LabelSlot) carry their own swap. */}
          {typeof children === 'string'
            ? <SwapText text={children} />
            : children || (label && <SwapText text={label} />)}
        </div>
      </motion.div>

      {/* Smart Interaction Layers */}
      {!disabled && (
        <>
          <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', borderRadius: 'inherit', pointerEvents: 'none', zIndex: 2 }}>
            <StateLayer 
              color={resolvedColor} 
              opacity={theme.opacity['Opacity.Hover']}
              parentRef={localRef}
            />
          </div>
          <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', borderRadius: 'inherit', pointerEvents: 'none', zIndex: 2 }}>
            <RippleLayer 
              color={resolvedColor}
              opacity={theme.opacity['Opacity.Pressed']}
              parentRef={localRef}
            />
          </div>
        </>
      )}

      {/* Success Mask Slide layer inside Core/Button - Moved to top of stack */}
      <SuccessLayer
        isSuccess={isSuccess}
        label={successLabel}
        size={size}
        zIndex={10}
        parentRef={localRef}
      />
    </motion.button>
  );
});

Button.displayName = 'Button';

export default Button;
