import qrcode from '../vendor/qrcode.mjs';
import { Icon } from './Icon';

/** Shown on the dispatcher screen while waiting for / talking to a caller who uses their own phone. */
export function PhonePanel({ code, baseUrl, phone, onStop }: { code: string; baseUrl: string; phone: 'waiting' | 'connected' | 'disconnected'; onStop: () => void }) {
  const link = `${baseUrl.replace(/\/+$/, '')}/caller?room=${code}`;
  const qr = qrcode(0, 'M');
  qr.addData(link);
  qr.make();
  const svg = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  const insecure = link.startsWith('http://') && !/\/\/(localhost|127\.0\.0\.1)/.test(link);
  return (
    <section className={`phone-panel ${phone}`} aria-label="Call from a phone">
      <div className="phone-qr" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="phone-info">
        <span className="read-label">
          <Icon name="ui-device-mobile" size={14} /> Caller's phone
        </span>
        {phone === 'connected' ? (
          <p className="phone-state on">Phone connected. The caller's words appear on the left.</p>
        ) : phone === 'disconnected' ? (
          <p className="phone-state">The phone hung up. Scan again to call back.</p>
        ) : (
          <p className="phone-state">Scan with the caller's phone, or open the link and enter the code.</p>
        )}
        <p className="phone-code">
          Code <b>{code}</b>
        </p>
        <p className="phone-link">{link}</p>
        {insecure && <p className="phone-warn">Phones only allow the microphone on https. Start with “npm run phone” for an https link.</p>}
      </div>
      <button className="quiet" onClick={onStop}>
        Stop
      </button>
    </section>
  );
}
