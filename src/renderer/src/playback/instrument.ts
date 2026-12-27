/** The score clock uses absolute audio seconds. Offset precedes transposition. */
export interface VoiceInstrument {
  noteOn(id: string, pitch: number, velocity: number, at: number, offset?: number): void
  noteOff(id: string, at: number): void
  limitNoteAt(id: string, at: number): void
  stopAll(fade?: number): void
}

export async function readSampleAsset(url: string, name: string): Promise<ArrayBuffer> {
  if (new URL(url).protocol === 'file:') {
    // Chromium fetch does not support file URLs; XHR also works inside app.asar.
    return new Promise((resolve, reject) => {
      const request = new XMLHttpRequest()
      request.open('GET', url)
      request.responseType = 'arraybuffer'
      request.timeout = 15000
      request.onload = () => {
        if ((request.status === 0 || request.status === 200) && request.response?.byteLength) {
          resolve(request.response)
        } else reject(new Error(name + ' 음원 파일을 읽지 못했습니다.'))
      }
      request.onerror = () => reject(new Error(name + ' 음원을 찾을 수 없습니다. 앱 설치를 확인해 주세요.'))
      request.ontimeout = () => reject(new Error(name + ' 음원 읽기 시간이 초과됐습니다.'))
      request.send()
    })
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw new Error(name + ' 음원을 찾을 수 없습니다. 앱 설치를 확인해 주세요.')
  return response.arrayBuffer()
}
