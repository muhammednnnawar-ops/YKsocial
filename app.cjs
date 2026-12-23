// CommonJS startup wrapper for HostArmada cPanel / CloudLinux Phusion Passenger.
// Set "Application startup file" in cPanel -> Setup Node.js App to: app.cjs
import('./server.js').catch((err) => {
  console.error('Failed to boot YKsocial server:', err);
  process.exit(1);
});
