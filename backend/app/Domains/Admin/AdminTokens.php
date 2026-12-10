<?php

namespace App\Domains\Admin;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Creates and checks the Bearer tokens of the admin API.
 */
final class AdminTokens
{
    public const PREFIX = 'hlt_';

    private const PATTERN = '/^hlt_[A-Za-z0-9_-]{43}$/';

    private const MIN_ENV_LENGTH = 32;

    private const NAME_LENGTH = 60;

    /** The last-used timestamps are written at most once a minute per token. */
    private const TOUCH_SECONDS = 60;

    /**
     * True when at least one valid token exists; otherwise the API does not exist.
     */
    public function enabled(): bool
    {
        return $this->envToken('token_write') !== null
            || $this->envToken('token_read') !== null
            || AdminToken::query()->whereNull('revoked_at')->exists();
    }

    /**
     * The principal for an Authorization header, or null.
     */
    public function authenticate(?string $header): ?AdminPrincipal
    {
        if ($header === null || preg_match('/^Bearer\s+(\S+)\s*$/i', $header, $match) !== 1) {
            return null;
        }
        $given = $match[1];

        // Compare against every configured token, also after a hit.
        $found = null;
        foreach (['write' => 'token_write', 'read' => 'token_read'] as $scope => $key) {
            $configured = $this->envToken($key);
            if ($configured !== null && hash_equals(hash('sha256', $configured), hash('sha256', $given)) && $found === null) {
                $found = new AdminPrincipal("env-{$scope}", 'serverconfiguratie ('.($scope === 'write' ? 'schrijven' : 'lezen').')', $scope);
            }
        }
        if ($found !== null) {
            return $found;
        }

        if (preg_match(self::PATTERN, $given) !== 1) {
            return null;
        }
        $token = AdminToken::query()
            ->where('token_hash', hash('sha256', $given))
            ->whereNull('revoked_at')
            ->first(['id', 'name', 'scope']);

        return $token === null ? null : new AdminPrincipal($token->id, $token->name, $token->scope === 'write' ? 'write' : 'read');
    }

    /**
     * Records that a token was used ($sync: a collection list was fetched, i.e. the dashboard synced).
     */
    public function touch(AdminPrincipal $principal, bool $sync): void
    {
        if (str_starts_with($principal->id, 'env-')) {
            return;
        }
        $limit = Carbon::now()->subSeconds(self::TOUCH_SECONDS);
        foreach (array_filter(['last_used_at' => true, 'last_sync_at' => $sync]) as $column => $_) {
            DB::table('admin_tokens')
                ->where('id', $principal->id)
                ->where(static fn (Builder $query) => $query->whereNull($column)->orWhere($column, '<', $limit))
                ->update([$column => Carbon::now()]);
        }
    }

    /**
     * Makes a token. The token itself is returned once and never stored.
     *
     * @return array{token: string, model: AdminToken}
     */
    public function create(string $name, string $scope): array
    {
        $name = trim((string) preg_replace('/[\x00-\x1f\x7f]/', '', $name));
        if ($name === '' || mb_strlen($name) > self::NAME_LENGTH) {
            throw new \InvalidArgumentException('Naam is verplicht en hoogstens '.self::NAME_LENGTH.' tekens.');
        }
        if (! in_array($scope, ['read', 'write'], true)) {
            throw new \InvalidArgumentException('Scope moet "read" of "write" zijn.');
        }
        $token = self::PREFIX.rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $model = AdminToken::query()->create([
            'name' => $name,
            'scope' => $scope,
            'token_hash' => hash('sha256', $token),
            'hint' => substr($token, -4),
            'created_at' => Carbon::now(),
        ]);

        return ['token' => $token, 'model' => $model];
    }

    /**
     * The tokens from the server configuration, for the overview in the app.
     *
     * @return list<array{name: string, scope: string}>
     */
    public function envList(): array
    {
        $list = [];
        foreach (['write' => 'token_write', 'read' => 'token_read'] as $scope => $key) {
            if ($this->envToken($key) !== null) {
                $list[] = ['name' => 'admin_'.$key, 'scope' => $scope];
            }
        }

        return $list;
    }

    private function envToken(string $key): ?string
    {
        $value = config("admin.{$key}");
        $value = is_string($value) ? trim($value) : '';

        return strlen($value) >= self::MIN_ENV_LENGTH ? $value : null;
    }
}
