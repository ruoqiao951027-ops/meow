import './PageHead.css'

// 全 App 共用的 ✕（dark：放大看照片的深色背景用）
export function CloseButton({ onClick, label = '關閉', className = '' }) {
  return <button type="button" className={`x-close ${className}`} onClick={onClick} aria-label={label}>✕</button>
}

// 跳出來的頁面共用的標題列：標題置中、右上角 ✕，往下滑時停在最上面
export default function PageHead({ title, onClose, label }) {
  return (
    <header className="page-head">
      <h1>{title}</h1>
      <CloseButton onClick={onClose} label={label} />
    </header>
  )
}
