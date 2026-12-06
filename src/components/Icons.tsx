import { Bell, House, LayoutGrid, Menu, MoreHorizontal, QrCode, Search, Share2, ShieldPlus, type LucideProps } from 'lucide-react'

// S02: one SVG icon set (Lucide, ISC licence) instead of text symbols, so every phone draws them the same.
// Icons are decoration: the word beside them is the label.
const base: LucideProps = { size: 24, strokeWidth: 2, 'aria-hidden': true, focusable: false }
export const Ico = {
  home: () => <House {...base} />,
  projects: () => <LayoutGrid {...base} />,
  scan: (p: LucideProps = {}) => <QrCode {...base} {...p} />,
  hse: () => <ShieldPlus {...base} />,
  more: () => <Menu {...base} />,
  search: (p: LucideProps = {}) => <Search {...base} size={22} {...p} />,
  bell: () => <Bell {...base} size={22} />,
  share: (p: LucideProps = {}) => <Share2 {...base} size={20} {...p} />,
  dots: (p: LucideProps = {}) => <MoreHorizontal {...base} size={20} {...p} />,
}
