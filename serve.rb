#!/usr/bin/env ruby
# Lokaler HTTPS-Server zum Testen auf dem iPhone im selben WLAN.
# Läuft mit dem Ruby, das auf jedem Mac vorinstalliert ist, keine Installation nötig.
#
#   ruby serve.rb               → https://<Mac-IP>:8443
#   ruby serve.rb 9000          → anderer Port
#   ruby serve.rb --http 8765   → einfaches HTTP (nur für localhost am Mac)
#
# Beim ersten Start wird in ./certs eine eigene kleine Zertifizierungsstelle (rootCA.pem)
# erzeugt. Die muss das iPhone einmalig vertrauen (siehe README). Das Server-Zertifikat
# wird automatisch neu ausgestellt, wenn sich die IP des Macs ändert.

require 'webrick'
require 'webrick/https'
require 'openssl'
require 'socket'
require 'fileutils'

ROOT  = File.expand_path(__dir__)
CERTS = File.join(ROOT, 'certs')
http_only = ARGV.delete('--http')
PORT = (ARGV[0] || (http_only ? 8765 : 8443)).to_i

def lan_ips
  Socket.ip_address_list.select { |a| a.ipv4? && !a.ipv4_loopback? && !a.ip_address.start_with?('169.254') }.map(&:ip_address)
end

def ensure_ca
  key_path, crt_path = File.join(CERTS, 'rootCA-key.pem'), File.join(CERTS, 'rootCA.pem')
  if File.exist?(key_path) && File.exist?(crt_path)
    return [OpenSSL::PKey::RSA.new(File.read(key_path)), OpenSSL::X509::Certificate.new(File.read(crt_path))]
  end
  key = OpenSSL::PKey::RSA.new(2048)
  ca = OpenSSL::X509::Certificate.new
  ca.version = 2
  ca.serial = rand(2**64)
  ca.subject = ca.issuer = OpenSSL::X509::Name.parse('/O=Ars Augmentata Dev/CN=Ars Augmentata Dev CA')
  ca.public_key = key.public_key
  ca.not_before = Time.now - 60
  ca.not_after = Time.now + 5 * 365 * 24 * 3600
  ef = OpenSSL::X509::ExtensionFactory.new(ca, ca)
  ca.add_extension(ef.create_extension('basicConstraints', 'CA:TRUE', true))
  ca.add_extension(ef.create_extension('keyUsage', 'keyCertSign,cRLSign', true))
  ca.add_extension(ef.create_extension('subjectKeyIdentifier', 'hash'))
  ca.sign(key, OpenSSL::Digest::SHA256.new)
  FileUtils.mkdir_p(CERTS)
  File.write(key_path, key.to_pem); File.chmod(0600, key_path)
  File.write(crt_path, ca.to_pem)
  puts "Neue Zertifizierungsstelle erzeugt: #{crt_path}"
  puts '→ Diese Datei einmalig aufs iPhone (AirDrop) und dort vertrauen (siehe README).'
  [key, ca]
end

def ensure_server_cert(ca_key, ca, ips)
  key_path, crt_path, ip_path = %w[server-key.pem server.pem server-ips.txt].map { |f| File.join(CERTS, f) }
  wanted = (ips + ['127.0.0.1']).sort.join(',')
  if File.exist?(key_path) && File.exist?(crt_path) && File.exist?(ip_path) && File.read(ip_path) == wanted
    crt = OpenSSL::X509::Certificate.new(File.read(crt_path))
    return [OpenSSL::PKey::RSA.new(File.read(key_path)), crt] if crt.not_after > Time.now + 86400
  end
  key = OpenSSL::PKey::RSA.new(2048)
  crt = OpenSSL::X509::Certificate.new
  crt.version = 2
  crt.serial = rand(2**64)
  crt.subject = OpenSSL::X509::Name.parse('/O=Ars Augmentata Dev/CN=localhost')
  crt.issuer = ca.subject
  crt.public_key = key.public_key
  crt.not_before = Time.now - 60
  crt.not_after = Time.now + 390 * 24 * 3600 # iOS akzeptiert max. ~398 Tage
  ef = OpenSSL::X509::ExtensionFactory.new(ca, crt)
  san = (['DNS:localhost'] + wanted.split(',').map { |ip| "IP:#{ip}" }).join(',')
  crt.add_extension(ef.create_extension('basicConstraints', 'CA:FALSE', true))
  crt.add_extension(ef.create_extension('keyUsage', 'digitalSignature,keyEncipherment', true))
  crt.add_extension(ef.create_extension('extendedKeyUsage', 'serverAuth'))
  crt.add_extension(ef.create_extension('subjectAltName', san))
  crt.sign(ca_key, OpenSSL::Digest::SHA256.new)
  File.write(key_path, key.to_pem); File.chmod(0600, key_path)
  File.write(crt_path, crt.to_pem)
  File.write(ip_path, wanted)
  puts "Server-Zertifikat ausgestellt für: #{san}"
  [key, crt]
end

opts = {
  Port: PORT,
  BindAddress: '0.0.0.0',
  DocumentRoot: ROOT,
  AccessLog: [],
  Logger: WEBrick::Log.new($stderr, WEBrick::Log::WARN),
  MimeTypes: WEBrick::HTTPUtils::DefaultMimeTypes.merge('js' => 'text/javascript', 'mjs' => 'text/javascript', 'json' => 'application/json'),
}

ips = lan_ips
unless http_only
  ca_key, ca = ensure_ca
  key, crt = ensure_server_cert(ca_key, ca, ips)
  opts.merge!(SSLEnable: true, SSLCertificate: crt, SSLPrivateKey: key, SSLExtraChainCert: [ca])
end

server = WEBrick::HTTPServer.new(opts)
# Beim Entwickeln immer frische Dateien; Zertifikate nicht ausliefern
server.mount_proc('/certs') { |_, res| res.status = 404 }
class << server
  def service(req, res)
    super
    res['Cache-Control'] = 'no-store'
  end
end
trap('INT') { server.shutdown }

scheme = http_only ? 'http' : 'https'
puts
ips.each { |ip| puts "iPhone (selbes WLAN):  #{scheme}://#{ip}:#{PORT}" } unless http_only
puts "Mac:                   #{scheme}://localhost:#{PORT}"
puts 'Beenden mit Ctrl+C'
server.start
