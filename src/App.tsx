

import './App.css'
import AudioControls from './components/AudioControls'
function App() {
  
   return (
    <div className="app">
      <div className="viz-box">VISUALIZER</div>
      <div className="meter-box">METER</div>
     <AudioControls/>
      <div className="messages-box">MESSAGES</div>
    </div>
  )
}

export default App
