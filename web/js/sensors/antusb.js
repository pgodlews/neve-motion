// The ANT+ USB stick through WebUSB: opening it, and moving bytes both ways. What the bytes mean is in ant.js.
import { Queue } from "./source.js";

export const STICKS = [{ vendorId: 0x0fcf, productId: 0x1008 }, { vendorId: 0x0fcf, productId: 0x1009 }];       // ANTUSB2, ANTUSB-m
export const isStick = (d) => STICKS.some((s) => s.vendorId === d.vendorId && s.productId === d.productId);
const taken = "The ANT+ stick is in use by another program or browser tab. Quit Garmin Express, Zwift and similar programs (also from the menu bar), then unplug the stick, plug it back in and try again.";

/** The stick to use: one the user has already allowed, or else Chrome's chooser, which must run inside a click. */
export async function chooseStick(usb) {
  if (!usb?.requestDevice) throw Error("This browser cannot use an ANT+ stick. Use Chrome or Edge on a computer, over https or on localhost.");
  const have = (await usb.getDevices()).find(isStick); if (have) return have;
  try { return await usb.requestDevice({ filters: STICKS }); } catch (e) {
    if (e.name === "NotFoundError") throw Object.assign(Error("No ANT+ stick was chosen. If the list was empty, plug the stick in and try again."), { cancelled: true });
    if (e.name === "SecurityError") throw Error("The browser blocked USB here. Open the page over https or on localhost, and start from a click.");
    throw Error(`The ANT+ stick could not be opened: ${e.message}`);
  }
}

export class UsbPort {
  constructor(device) { this.device = device; this.onbytes = this.onclose = () => {}; this.q = new Queue(); this.live = false; }
  async open() {
    const d = this.device;
    try { if (d.opened) await d.close(); await d.open(); } catch (e) {
      throw Error(/access|denied|permission/i.test(e.message) ? `${taken} On Windows the stick also needs the WinUSB driver (see docs/SENSORS.md).` : `The ANT+ stick could not be opened. ${e.message}`);
    }
    try {
      if (!d.configuration) await d.selectConfiguration(1);
      const bulk = (i, dir) => i.alternate.endpoints.find((e) => e.type === "bulk" && e.direction === dir), face = d.configuration.interfaces.find((i) => bulk(i, "in") && bulk(i, "out"));
      if (!face) throw Error("This USB device does not look like an ANT+ stick.");
      this.in = bulk(face, "in"); this.out = bulk(face, "out");
      try { await d.claimInterface(face.interfaceNumber); } catch { throw Error(taken); }
    } catch (e) { await d.close().catch(() => {}); throw e; }
    this.live = true; this.listen();
  }
  async listen() {
    let odd = 0;
    while (this.live) {
      try {
        const r = await this.device.transferIn(this.in.endpointNumber, this.in.packetSize || 64);
        if (r.status === "stall") { if (++odd > 5) throw Error("stalled"); await this.device.clearHalt("in", this.in.endpointNumber); continue; }
        odd = 0; if (r.data?.byteLength) this.onbytes(r.data);
      } catch (e) { if (this.live) { this.live = false; this.device.close().catch(() => {}); this.onclose(e); } }
    }
  }
  send(bytes) { return this.q.run(() => { if (!this.live) throw Error("The ANT+ stick is not connected."); return this.device.transferOut(this.out.endpointNumber, bytes); }); }
  async close() { this.live = false; await this.device.close().catch(() => {}); }
}
