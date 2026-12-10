<?php

namespace App\Domains\Admin;

/**
 * Who called the admin API: a token from the database or one from the server configuration (id env-read, env-write).
 */
final readonly class AdminPrincipal
{
    public function __construct(
        public string $id,
        public string $name,
        public string $scope,
    ) {}

    public function canWrite(): bool
    {
        return $this->scope === 'write';
    }
}
