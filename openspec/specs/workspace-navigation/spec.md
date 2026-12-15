# workspace-navigation Specification

## Purpose

Facilita el acceso reconocible a las vistas del espacio de trabajo mediante una barra lateral adaptable.

## Requirements

### Requirement: Barra lateral colapsable

El sistema SHALL permitir colapsar y volver a expandir la barra lateral, manteniendo disponibles las opciones de navegación en ambos estados.

#### Scenario: Colapsar la barra

- **WHEN** el usuario colapsa la barra lateral
- **THEN** se ocultan los textos y permanecen visibles los iconos de las vistas

#### Scenario: Expandir la barra

- **WHEN** el usuario expande la barra lateral colapsada
- **THEN** vuelven a mostrarse los nombres de las vistas

### Requirement: Iconos de navegación identificativos

El sistema SHALL identificar cada vista mediante un icono reconocible en lugar de los números 01, 02 y 03, y SHALL conservar nombres accesibles para las opciones y el control de colapsado.

#### Scenario: Navegar con la barra colapsada

- **WHEN** la barra está colapsada
- **THEN** cada vista, incluida la de hipotecas contratadas, se puede identificar y abrir mediante su icono y su nombre accesible
