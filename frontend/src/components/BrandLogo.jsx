// The jFit logo, as in assets/logo: the JF mark with its arrow (378×264, brand
// green) and the lockup (mark, then "j" plus "Fit" in brand green). Brand colours,
// not the accent: the accent is the user's, the logo is not. Never mirrored in RTL.

const SHAPES = [
  '440.8,124.2 442.5,124.8 442.5,128.2 437.2,186.5 436,186.8 421.8,176.2 419.5,176.2 359.2,252.8 357.2,253 340.8,200.8 321.5,224.2 306.2,224.2 347.5,153 348.5,152.8 349.8,155.8 363.2,197.8 365.8,201.8 397.2,159.8 396.8,157.5 382.5,148 381.8,145.8',
  '284.2,191 312,191.2 312.2,193 295,224 287.8,225 281.5,261.2 241.8,261.8 253.2,191.8',
  '144,191.2 238.8,191.2 238.8,197.5 227,262.5 206.8,268.2 193.8,275.8 183.8,284 193.8,225.2 138.2,224.2 140.5,206.2',
  '230.2,271.8 352.2,272.2 345.5,306 273.8,306.2 259,383.2 222,383.8 219.8,382.8 232.5,311 233,306.5 232,306 225.2,306 223.2,307.5 210.8,339.2 203.5,351.2 195,361.5 188.2,367.8 177.8,374.8 168.8,379 156.2,382.5 144.2,384 129.2,383.8 116.2,381.2 104.8,377 94.8,371.5 84.5,363.5 75.8,354.5 68.2,343.2 70,339.8 95,318.2 98.2,316.8 108.8,333.2 121.2,343.5 135.5,347.5 145.8,347 154,344.8 163.8,339 170.5,332 177.8,318.8 184.2,301.2 195.5,287 211,277 221.2,273.2',
]

/** The mark alone, `height` px high (width follows, 378:264). `color` only for a one-colour use. */
export function BrandMark({ height = 24, color = '#a3e635', className, style }) {
  return (
    <svg className={className} viewBox="66 123 378 264" width={height * 378 / 264} height={height}
      fill={color} aria-hidden="true" focusable="false" style={{ flex: 'none', ...style }}>
      {SHAPES.map(p => <polygon key={p} points={p} />)}
    </svg>
  )
}

/**
 * The lockup at `size` px type: mark 1.07× the type high, a gap of 0.2×, the mark's middle at
 * 0.36× above the baseline (opengym-logo-dark.svg). "j" follows the theme (index.css .brand-lockup).
 */
export default function BrandLogo({ size = 34, as: Tag = 'span', className = '', style }) {
  return (
    <Tag className={('brand-lockup ' + className).trim()} dir="ltr" style={{ fontSize: size, ...style }}>
      <svg className="brand-lockup-mark" viewBox="66 123 378 264" aria-hidden="true" focusable="false">
        {SHAPES.map(p => <polygon key={p} points={p} />)}
      </svg>
      <span className="brand-lockup-open">j</span><span className="brand-lockup-gym">Fit</span>
    </Tag>
  )
}
