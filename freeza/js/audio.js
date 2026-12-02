// Sons do DragonMine Z via WebAudio (precisa ser ligado no clique do jogador, regra dos navegadores)
// volume geral dos efeitos (28/11: era 0.7; 0.35 ainda alto; agora 0.175)
const VOL = 0.175;

export class Sfx {
  constructor(base) { this.base = base; this.buf = {}; this.ctx = null; this.muted = false; }
  unlock() {
    if (!this.ctx) {
      // o botão do site já cria o contexto dentro do clique (o iPhone só libera som assim)
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = window.__zkAudio || new AC();
      window.__zkAudio = this.ctx;
      this.master = this.ctx.createGain();
      this.master.gain.value = VOL;
      // limitador: soco + explosão + Kamehameha juntos não estouram
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -20; comp.knee.value = 8; comp.ratio.value = 4;
      comp.attack.value = 0.003; comp.release.value = 0.25;
      this.master.connect(comp); comp.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }
  async load(names, onEach) {
    await Promise.all(names.map(async n => {
      try {
        const r = await fetch(`${this.base}/${n}.mp3`);
        const ab = await r.arrayBuffer();
        this.buf[n] = await new Promise((ok, err) => this.ctx.decodeAudioData(ab, ok, err));
      } catch (e) { console.warn('som', n, e); }
      onEach && onEach();
    }));
  }
  play(n, { vol = 1, rate = 1, loop = false, detune = 0 } = {}) {
    const b = this.buf[n];
    if (!b || !this.ctx || this.muted) return { stop() {}, setVol() {} };
    const src = this.ctx.createBufferSource();
    src.buffer = b; src.loop = loop; src.playbackRate.value = rate; if (detune) src.detune.value = detune;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(g); g.connect(this.master); src.start();
    return {
      stop: (fade = 0.08) => {
        try { const t = this.ctx.currentTime; g.gain.setTargetAtTime(0, t, fade / 3); src.stop(t + fade + 0.05); } catch (e) {}
      },
      setVol: v => { g.gain.value = v; },
    };
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : VOL; }
}
