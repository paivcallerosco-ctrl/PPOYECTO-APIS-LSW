# Spec: The Wheel

## Purpose
Definir el ciclo de vida y las reglas de transición de estados para la estrategia The Wheel.

## Requirements

### Requirement: Transición de CSP a Acciones
El sistema SHALL crear automáticamente una posición de tipo "ACCIONES" cuando un Cash-Secured Put (CSP) sea asignado, calculando el costo base ajustado (Strike - Prima).

#### Scenario: Asignación de un Put
- **WHEN** el usuario ejecuta la acción "ASIGNAR" sobre un CSP abierto
- **THEN** el sistema cambia el estado del Put a "ASIGNADA" y crea una nueva posición de ACCIONES con el costo_base_ajustado.

### Requirement: Cierre Consistente
El sistema SHALL cerrar las acciones subyacentes de un ciclo cuando el Covered Call de ese mismo ciclo sea ejercido, usando una transacción de base de datos.

#### Scenario: Ejercicio del Covered Call
- **WHEN** el usuario ejecuta la acción "EJERCER" sobre un Covered Call
- **THEN** el sistema cambia el Call a "CERRADA" y también cierra las ACCIONES vinculadas al mismo `ciclo_id`.