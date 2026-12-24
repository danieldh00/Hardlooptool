<?php

namespace App\Models;

use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

/**
 * An account of the app. All accounts share one data set (ADR 0004). Authenticated via Sanctum SPA cookies.
 *
 * @property string $id
 * @property string $name
 * @property string $email
 * @property string $password
 * @property string|null $athlete
 * @property int|null $height_cm
 * @property int|null $inseam_cm
 * @property int|null $birth_year
 * @property int|null $weight_kg
 */
#[Fillable(['name', 'email', 'password'])]
#[Hidden(['password', 'remember_token'])]
class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, HasUuids, Notifiable;

    /**
     * Not chosen yet; set here so a freshly created model can be read in strict mode.
     *
     * @var array<string, mixed>
     */
    protected $attributes = ['athlete' => null, 'height_cm' => null, 'inseam_cm' => null, 'birth_year' => null, 'weight_kg' => null];

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'immutable_datetime',
            'password' => 'hashed',
            'height_cm' => 'integer',
            'inseam_cm' => 'integer',
            'birth_year' => 'integer',
            'weight_kg' => 'integer',
        ];
    }
}
