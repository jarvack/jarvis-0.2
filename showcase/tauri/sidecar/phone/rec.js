// Hands the microphone's sound to the page, a little at a time.
registerProcessor('rec', class extends AudioWorkletProcessor { process(inputs) { const c = inputs[0]?.[0]; if (c) this.port.postMessage(c.slice(0)); return true; } });
