<?php

namespace App\Domains\Push;

/** A validated device subscription. Only known push services are accepted (ported from validSubscription). */
final class Subscription
{
    private const HOSTS = ['/\.push\.apple\.com$/', '/^fcm\.googleapis\.com$/', '/^android\.googleapis\.com$/', '/\.push\.services\.mozilla\.com$/', '/\.notify\.windows\.com$/'];

    public function __construct(
        public readonly string $endpoint,
        public readonly string $p256dh,
        public readonly string $auth,
    ) {}

    /**
     * @param  array<mixed, mixed>  $input  as sent by PushSubscription.toJSON()
     */
    public static function fromInput(array $input): ?self
    {
        $endpoint = $input['endpoint'] ?? null;
        $keys = $input['keys'] ?? null;
        if (! is_string($endpoint) || strlen($endpoint) > 1000 || ! is_array($keys)) {
            return null;
        }
        $parts = parse_url($endpoint);
        $host = is_array($parts) ? ($parts['host'] ?? null) : null;
        if (! is_array($parts) || ($parts['scheme'] ?? null) !== 'https' || ! is_string($host) || isset($parts['port']) || isset($parts['user']) || isset($parts['pass'])) {
            return null;
        }
        $allowed = false;
        foreach (self::HOSTS as $pattern) {
            if (preg_match($pattern, $host) === 1) {
                $allowed = true;
            }
        }
        $p256dh = is_string($keys['p256dh'] ?? null) ? $keys['p256dh'] : '';
        $auth = is_string($keys['auth'] ?? null) ? $keys['auth'] : '';
        if (! $allowed || strlen(self::decode($p256dh)) !== 65 || strlen(self::decode($auth)) !== 16) {
            return null;
        }

        return new self($endpoint, $p256dh, $auth);
    }

    /**
     * @return array{endpoint: string, keys: array{p256dh: string, auth: string}}
     */
    public function toArray(): array
    {
        return ['endpoint' => $this->endpoint, 'keys' => ['p256dh' => $this->p256dh, 'auth' => $this->auth]];
    }

    public function host(): string
    {
        $host = parse_url($this->endpoint, PHP_URL_HOST);

        return is_string($host) ? $host : '';
    }

    private static function decode(string $text): string
    {
        return base64_decode(strtr($text, '-_', '+/'), false) ?: '';
    }
}
