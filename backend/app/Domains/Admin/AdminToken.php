<?php

namespace App\Domains\Admin;

use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * A Bearer token of the admin API. Only the SHA-256 of the token is stored.
 *
 * @property string $id
 * @property string $name
 * @property string $scope
 * @property string $token_hash
 * @property string $hint
 * @property CarbonImmutable $created_at
 * @property CarbonImmutable|null $revoked_at
 * @property string|null $rotated_to
 * @property CarbonImmutable|null $last_used_at
 * @property CarbonImmutable|null $last_sync_at
 */
final class AdminToken extends Model
{
    use HasUuids;

    public $timestamps = false;

    protected $table = 'admin_tokens';

    /** @var list<string> */
    protected $fillable = ['name', 'scope', 'token_hash', 'hint', 'created_at'];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'created_at' => 'immutable_datetime',
            'revoked_at' => 'immutable_datetime',
            'last_used_at' => 'immutable_datetime',
            'last_sync_at' => 'immutable_datetime',
        ];
    }
}
