// The GymOn logo and seasonal/festival brand mark. Automatically displays the active
// season or festival icon from lib/gymon-logos.js alongside the "GymOn" wordmark.
import { t, useLang } from '../lib/i18n.js'
import { useActiveGymonLogo } from '../lib/gymon-logos.js'

/** The active GymOn icon mark alone, `height` px square. */
export function BrandMark({ height = 28, logoId = null, className = '', style }) {
  const logo = useActiveGymonLogo(logoId)
  return (
    <img
      src={logo.src}
      alt="GymOn"
      width={height}
      height={height}
      draggable="false"
      className={('brand-mark-img ' + className).trim()}
      style={{ width: height, height, borderRadius: Math.round(height * 0.22), objectFit: 'cover', flex: 'none', ...style }}
    />
  )
}

/**
 * The GymOn lockup at `size` px type: active seasonal/festival icon mark followed by "GymOn".
 */
export default function BrandLogo({ size = 34, as: Tag = 'span', logoId = null, showSeason = false, className = '', style }) {
  useLang()
  const logo = useActiveGymonLogo(logoId)
  const iconSize = Math.round(size * 1.25)
  return (
    <Tag className={('brand-lockup ' + className).trim()} dir="ltr" style={{ fontSize: size, ...style }}>
      <img
        className="brand-lockup-img"
        src={logo.src}
        alt=""
        width={iconSize}
        height={iconSize}
        draggable="false"
        aria-hidden="true"
      />
      <span className="brand-lockup-open">Gym</span><span className="brand-lockup-gym">On</span>
      {showSeason && logo.id !== 'default' && (
        <span className="gymon-season-pill" style={{ '--pill-hex': logo.hex }}>{t(logo.label)}</span>
      )}
    </Tag>
  )
}
