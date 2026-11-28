import { useEffect, useRef, useState } from 'react'

export function useVoice(onText, onInterrupt) {
  const [enabled,setEnabled] = useState(false)
  const [transcript,setTranscript] = useState('')
  const [error,setError] = useState('')
  const [speaking,setSpeaking] = useState(false)
  const [bars,setBars] = useState(Array(22).fill(3))
  const current = useRef(null)
  const callbacks = useRef({onText,onInterrupt})
  callbacks.current = {onText,onInterrupt}

  function silence() {
    window.speechSynthesis?.cancel()
    setSpeaking(false)
  }
  function stop() {
    const voice = current.current
    current.current = null
    voice?.recognition?.abort()
    voice?.stream?.getTracks().forEach(track => track.stop())
    if (voice?.frame) cancelAnimationFrame(voice.frame)
    voice?.context?.close().catch(() => {})
    silence()
    setEnabled(false)
    setTranscript('')
    setBars(Array(22).fill(3))
  }
  useEffect(() => stop, [])

  async function start() {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition || !navigator.mediaDevices || !window.speechSynthesis) {
      setError('Live voice requires a browser with speech recognition and microphone access. Chat is available.')
      return
    }
    const voice = {}
    current.current = voice
    setError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})
      if (current.current !== voice) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      voice.stream = stream
      voice.context = new AudioContext()
      await voice.context.resume()
      if (current.current !== voice) return
      const analyser = voice.context.createAnalyser()
      analyser.fftSize = 256
      voice.context.createMediaStreamSource(stream).connect(analyser)
      const samples = new Uint8Array(analyser.fftSize)
      function draw() {
        analyser.getByteTimeDomainData(samples)
        setBars(Array.from({length:22},(_,i) => {
          const window = samples.subarray(i * 10, i * 10 + 10)
          return 3 + Math.min(34, Math.max(...window.map(sample => Math.abs(sample-128))))
        }))
        voice.frame = requestAnimationFrame(draw)
      }
      draw()
      const recognition = new Recognition()
      voice.recognition = recognition
      recognition.continuous = true
      recognition.interimResults = true
      recognition.lang = 'en-US'
      recognition.onspeechstart = () => {
        if (current.current !== voice) return
        silence()
        callbacks.current.onInterrupt()
      }
      recognition.onresult = event => {
        if (current.current !== voice) return
        let interim = ''
        let final = ''
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i]
          if (result.isFinal) final += result[0].transcript + ' '
          else interim += result[0].transcript
        }
        setTranscript(interim)
        if (final.trim()) callbacks.current.onText(final.trim())
      }
      recognition.onerror = event => {
        if (current.current !== voice || ['aborted','no-speech'].includes(event.error)) return
        stop()
        setError('Voice connection ended (' + event.error + '). You can reconnect or keep chatting.')
      }
      recognition.onend = () => {
        if (current.current !== voice) return
        try { recognition.start() } catch {
          stop()
          setError('Voice disconnected. Turn it on to reconnect.')
        }
      }
      recognition.start()
      setEnabled(true)
    } catch {
      if (current.current !== voice) return
      stop()
      setError('Microphone access failed. Check browser permissions or continue in chat.')
    }
  }
  function speak(text) {
    if (!current.current) return
    silence()
    const speech = new SpeechSynthesisUtterance(text.replace(/ \[Policy: [^\]]+\]/g,''))
    speech.onstart = () => setSpeaking(true)
    speech.onend = speech.onerror = () => setSpeaking(false)
    window.speechSynthesis.speak(speech)
  }
  return {enabled, transcript, error, speaking, bars, start, stop, speak, silence}
}
