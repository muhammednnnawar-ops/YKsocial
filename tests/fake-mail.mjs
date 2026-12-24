// A mail server that keeps what it receives. Addresses containing "bounce" are refused.
import net from 'node:net';

export const mails = [];

export async function startFakeMail() {
  const server = fakeMailServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return server;
}

/** The text of the newest message to this address, once more than `after` have arrived. */
export async function mailTo(email, after = 0, tries = 40) {
  for (let i = 0; i < tries; i++) {
    const found = mails.filter((m) => m.to === email);
    if (found.length > after) {
      const { raw } = found.at(-1);
      const encoded = raw.slice(raw.indexOf('\n\n'));
      return /base64/i.test(raw) ? Buffer.from(encoded, 'base64').toString('utf8') : encoded.replace(/=\n/g, '').replace(/=3D/g, '=');
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return '';
}

/** Just enough SMTP to receive a message. */
function fakeMailServer() {
  return net.createServer((socket) => {
    let to = '', data = null, buffer = '';
    socket.write('220 fake\r\n');
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      buffer += chunk;
      for (let end; (end = buffer.indexOf('\r\n')) >= 0; ) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data !== null) {
          if (line !== '.') data += `${line}\n`;
          else {
            mails.push({ to, raw: data });
            data = null;
            socket.write('250 stored\r\n');
          }
        } else if (/^RCPT TO/i.test(line)) {
          to = /<(.*)>/.exec(line)[1];
          socket.write(to.includes('bounce') ? '550 no such user\r\n' : '250 ok\r\n');
        } else if (/^DATA/i.test(line)) {
          data = '';
          socket.write('354 go\r\n');
        } else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
}
