<?php

namespace App\Domains\Admin\Access;

use App\Domains\Admin\AdminError;
use App\Domains\Admin\AdminToken;
use App\Domains\Admin\AdminTokens;
use App\Domains\Audit\AuditEntry;
use App\Domains\Audit\AuditLog;
use App\Models\User;
use Illuminate\Contracts\Session\Session;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;

/**
 * Management of the admin API from the app (Settings > API access): the admin password, unlocking, tokens and the
 * audit log. Three layers: a signed-in user, then unlocked with the admin password (30 minutes), then every change asks
 * for the password again. Every action is audited (never with a token or password).
 */
final class AdminAccess
{
    private const MIN_PASSWORD = 12;

    private const MAX_PASSWORD = 256;

    private const ATTEMPTS = 10;

    public function __construct(
        private readonly AdminSettings $settings,
        private readonly AdminUnlock $unlock,
        private readonly AdminTokens $tokens,
        private readonly AuditLog $audit,
    ) {}

    public function passwordSet(): bool
    {
        return $this->hash() !== null;
    }

    public function unlockedUntil(Session $session): ?int
    {
        return $this->unlock->until($session, $this->hash());
    }

    /**
     * Sets, resets or changes the admin password. Setting and resetting prove who you are with the password of your own
     * account ($accountPassword); changing asks for the current admin password. A reset also revokes every token.
     *
     * @return array{unlockedUntil: int, revoked: int}
     */
    public function savePassword(User $user, Session $session, string $newPassword, ?string $accountPassword, ?string $current, bool $reset): array
    {
        $existing = $this->hash();
        $revoked = 0;
        if ($existing === null || $reset) {
            $this->attempt();
            if ($accountPassword === null || ! Hash::check($accountPassword, $user->password)) {
                $this->audit->record('admin_access.password_rejected', $user->id, ['target' => 'accountwachtwoord']);
                throw new AdminError(401, 'wrong_code', 'Onjuist wachtwoord van je account.');
            }
            $action = $existing === null ? 'password_set' : 'password_reset';
        } else {
            $this->confirm($user, $current);
            $action = 'password_changed';
        }
        if (mb_strlen($newPassword) < self::MIN_PASSWORD || mb_strlen($newPassword) > self::MAX_PASSWORD) {
            throw new AdminError(400, 'weak_password', 'Kies een wachtwoord van minimaal '.self::MIN_PASSWORD.' tekens (hoogstens '.self::MAX_PASSWORD.').');
        }

        $hash = Hash::make($newPassword);
        $this->settings->put(AdminSettings::PASSWORD_HASH, $hash);
        if ($action === 'password_reset') {
            $revoked = AdminToken::query()->whereNull('revoked_at')->update(['revoked_at' => Carbon::now()]);
        }
        $this->audit->record("admin_access.{$action}", $user->id, $revoked > 0 ? ['target' => "{$revoked} token(s) ingetrokken"] : []);

        return ['unlockedUntil' => $this->unlock->open($session, $hash), 'revoked' => $revoked];
    }

    public function unlock(User $user, Session $session, string $password): int
    {
        if ($this->hash() === null) {
            throw new AdminError(409, 'no_password', 'Stel eerst een beheerderswachtwoord in.');
        }
        $this->confirm($user, $password);
        $this->audit->record('admin_access.unlocked', $user->id);

        return $this->unlock->open($session, (string) $this->hash());
    }

    public function lock(Session $session): void
    {
        $this->unlock->close($session);
    }

    /**
     * Checks the admin password (rate limited, one bucket for everyone); 401 when wrong.
     */
    public function confirm(User $user, ?string $password): void
    {
        $this->attempt();
        $hash = $this->hash();
        if ($hash === null || $password === null || $password === '' || mb_strlen($password) > self::MAX_PASSWORD || ! Hash::check($password, $hash)) {
            $this->audit->record('admin_access.password_rejected', $user->id, ['target' => 'beheerderswachtwoord']);
            throw new AdminError(401, 'wrong_password', 'Onjuist beheerderswachtwoord.');
        }
    }

    /**
     * @return array{token: string, item: array<string, mixed>}
     */
    public function createToken(User $user, string $name, string $scope): array
    {
        try {
            $created = $this->tokens->create($name, $scope);
        } catch (\InvalidArgumentException $error) {
            throw AdminError::invalid($error->getMessage());
        }
        $this->audit->record('admin_access.token_created', $user->id, ['target' => "{$created['model']->name} ({$created['model']->scope}, …{$created['model']->hint})"]);

        return ['token' => $created['token'], 'item' => self::item($created['model'])];
    }

    /**
     * A new secret with the same name and scope; the old one stops working at once.
     *
     * @return array{token: string, item: array<string, mixed>, previous: string}
     */
    public function rotateToken(User $user, string $id): array
    {
        $old = AdminToken::query()->find($id);
        if ($old === null) {
            throw AdminError::notFound('Token niet gevonden.');
        }
        if ($old->revoked_at !== null) {
            throw AdminError::invalid('Een ingetrokken token kun je niet roteren; maak een nieuw token.');
        }
        $created = $this->tokens->create($old->name, $old->scope);
        $old->forceFill(['revoked_at' => Carbon::now(), 'rotated_to' => $created['model']->id])->save();
        $this->audit->record('admin_access.token_rotated', $user->id, ['target' => "{$old->name} ({$old->scope}, nieuw …{$created['model']->hint})"]);

        return ['token' => $created['token'], 'item' => self::item($created['model']), 'previous' => $old->id];
    }

    /**
     * @return array<string, mixed>
     */
    public function revokeToken(User $user, string $id): array
    {
        $token = AdminToken::query()->find($id);
        if ($token === null) {
            throw AdminError::notFound('Token niet gevonden.');
        }
        if ($token->revoked_at === null) {
            $token->forceFill(['revoked_at' => Carbon::now()])->save();
            $this->audit->record('admin_access.token_revoked', $user->id, ['target' => "{$token->name} ({$token->scope}, …{$token->hint})"]);
        }

        return self::item($token);
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function tokens(): array
    {
        return array_values(AdminToken::query()->orderByDesc('created_at')->get()->map(static fn (AdminToken $token): array => self::item($token))->all());
    }

    /**
     * The newest audit entries of the admin area and of the admin API writes.
     *
     * @return list<array<string, mixed>>
     */
    public function audit(int $limit = 100): array
    {
        $entries = AuditEntry::query()
            ->where(static fn (Builder $query) => $query->where('event', 'like', 'admin_access.%')->orWhere('event', 'admin_api.write'))
            ->orderByDesc('occurred_at')
            ->limit($limit)
            ->get(['event', 'context', 'occurred_at']);

        $items = [];
        foreach ($entries as $entry) {
            $context = $entry->context ?? [];
            $write = $entry->event === 'admin_api.write';
            $items[] = [
                'ts' => $entry->occurred_at->getTimestampMs(),
                'action' => $write ? 'api_write' : substr($entry->event, strlen('admin_access.')),
                'actor' => $write ? 'token: '.(is_string($context['token'] ?? null) ? $context['token'] : '-') : 'beheerder',
                'target' => $write ? trim(($context['method'] ?? '').' '.($context['collection'] ?? '-').(isset($context['id']) ? '/'.$context['id'] : '')) : ($context['target'] ?? null),
                'status' => $write ? ($context['status'] ?? null) : null,
            ];
        }

        return $items;
    }

    /**
     * Tokens from the server configuration (fallback), for the overview.
     *
     * @return list<array{name: string, scope: string}>
     */
    public function envTokens(): array
    {
        return $this->tokens->envList();
    }

    /**
     * The token as the app shows it (no hash, hint with an ellipsis, times in epoch ms).
     *
     * @return array<string, mixed>
     */
    public static function item(AdminToken $token): array
    {
        return [
            'id' => $token->id,
            'name' => $token->name,
            'scope' => $token->scope,
            'hint' => '…'.$token->hint,
            'createdAt' => $token->created_at->getTimestampMs(),
            'revokedAt' => $token->revoked_at?->getTimestampMs(),
            'rotatedTo' => $token->rotated_to,
            'lastUsedAt' => $token->last_used_at?->getTimestampMs(),
            'lastSyncAt' => $token->last_sync_at?->getTimestampMs(),
        ];
    }

    private function hash(): ?string
    {
        return $this->settings->get(AdminSettings::PASSWORD_HASH);
    }

    /**
     * Counts a password attempt in one shared bucket (behind the tunnel everything comes from one address): 10 per 15 minutes.
     */
    private function attempt(): void
    {
        $key = 'admin-password';
        if (RateLimiter::tooManyAttempts($key, self::ATTEMPTS)) {
            throw new AdminError(429, 'rate_limited', 'Te veel verzoeken, probeer het zo opnieuw.', headers: ['Retry-After' => (string) RateLimiter::availableIn($key)]);
        }
        RateLimiter::hit($key, 15 * 60);
    }
}
