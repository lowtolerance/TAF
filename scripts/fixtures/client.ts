import {clients, clientCaps, identifyClient, inspectClient, detectClient, capabilitiesFor} from '@lowtolerance/taf/term/client';
import {adaptiveDisplay,graphicsMode} from '@lowtolerance/taf/term/bitmap';
import {TerminalSession, type ByteTransport} from '@lowtolerance/taf/session';
import {negotiateMedia} from '@lowtolerance/taf/term/media';
import {runApp} from '@lowtolerance/taf/runtime';

export async function caller(transport:ByteTransport) {
  const caps = await detectClient(transport,{allow:{sixel:true,keyboard:true,mouse:true,pixelMouse:true},choices:{mouse:'none'}});
  const mode = graphicsMode(clientCaps(caps),'auto');
  const report = inspectClient(transport);
  const session = new TerminalSession(transport);
  adaptiveDisplay(session,{request:'auto',maxBitmapBytes:4096}).release();
  const media = await negotiateMedia(session,{graphics:'auto',cacheConsent:false});
  const fx=media.effect({kind:"burst",x:0,y:0});
  for(const cell of fx.sample(0)) session.screen.put(cell.x,cell.y,cell.ch);
  const view = await runApp(session, ui => {
    const drag:boolean = ui.capabilities.drag;
    return drag ? ui.capabilities : capabilitiesFor(ui);
  },{audio:media.audio});
  const effects:boolean = view.audio.effects;
  media.dispose();
  // @ts-expect-error Applications do not get the host's raw identification report.
  void view.client;
  return {mode,view,report,clients,local:identifyClient(process.env.TERM, process.env)};
}
