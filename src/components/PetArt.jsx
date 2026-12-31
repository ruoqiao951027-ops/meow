import cat from '../assets/art-cat.webp'
import dog from '../assets/art-dog.webp'
import calendar from '../assets/art-calendar.webp'
import './PetArt.css'

const ART = { cat: [cat, 509, 520], dog: [dog, 393, 520], calendar: [calendar, 493, 460] }

// 空白處的裝飾插圖。show：由左到右放哪些；face：貓狗面對面（最右邊那隻轉過來；只有一隻時就是面向左邊）
export default function PetArt({ show = ['cat', 'dog'], face = false, className = '' }) {
  return (
    <div className={`pet-art ${face ? 'face' : ''} ${className}`} aria-hidden="true">
      {show.map((k) => (
        <img key={k} className={`art-${k}`} src={ART[k][0]} width={ART[k][1]} height={ART[k][2]} alt="" draggable="false" />
      ))}
    </div>
  )
}
