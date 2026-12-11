<?php

namespace App\Domains\System;

use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * A request to update the stack, made in the app and executed by the host (servertaak 0011).
 *
 * @property string $id
 * @property string|null $requested_by
 * @property string $status pending, running, done or failed
 * @property string $from_version
 * @property string|null $message
 * @property CarbonImmutable $requested_at
 * @property CarbonImmutable|null $started_at
 * @property CarbonImmutable|null $finished_at
 */
final class UpdateRequest extends Model
{
    use HasUuids;

    public $timestamps = false;

    protected $table = 'update_requests';

    /** @var list<string> */
    protected $fillable = ['requested_by', 'status', 'from_version', 'message', 'requested_at'];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'requested_at' => 'immutable_datetime',
            'started_at' => 'immutable_datetime',
            'finished_at' => 'immutable_datetime',
        ];
    }
}
