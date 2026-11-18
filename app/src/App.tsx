import { Routes, Route } from 'react-router'
import Home from './pages/Home'
import StickerPoc from './pages/StickerPoc'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/sticker-poc" element={<StickerPoc />} />
    </Routes>
  )
}
