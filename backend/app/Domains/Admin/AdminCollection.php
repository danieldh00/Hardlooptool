<?php

namespace App\Domains\Admin;

/**
 * One collection of the admin API (the register of the contract). /meta, openapi.json, input validation and the routes
 * are all derived from it.
 */
final readonly class AdminCollection
{
    /**
     * @param  list<AdminField>  $fields
     */
    public function __construct(
        public string $name,
        public string $label,
        public string $titleField,
        public array $fields,
        public bool $writable = true,
        public bool $creatable = true,
        public bool $deletable = true,
        public bool $computed = false,
    ) {}

    /**
     * Allowed HTTP methods on the collection path ($item false) or on an item path ($item true).
     *
     * @return list<string>
     */
    public function allowedMethods(bool $item): array
    {
        if ($item) {
            return ['GET', ...($this->writable ? ['PUT'] : []), ...($this->deletable ? ['DELETE'] : [])];
        }

        return ['GET', ...($this->creatable ? ['POST'] : [])];
    }

    /**
     * @return array<string, mixed>
     */
    public function describe(): array
    {
        return [
            'name' => $this->name,
            'label' => $this->label,
            'writable' => $this->writable,
            'creatable' => $this->creatable,
            'deletable' => $this->deletable,
            'titleField' => $this->titleField,
            'fields' => array_map(static fn (AdminField $field): array => $field->describe(), $this->fields),
        ];
    }
}
