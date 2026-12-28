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

#### Scenario: Navegación inferior en móvil

- **WHEN** el espacio de trabajo se muestra en una pantalla móvil
- **THEN** el control de colapsado no se muestra y los nombres de las vistas permanecen visibles, aunque la barra se hubiera colapsado en escritorio

### Requirement: Inicio de las vistas

El sistema SHALL mostrar la parte superior de la página al navegar entre vistas distintas.

#### Scenario: Cambiar de vista tras desplazarse

- **WHEN** el usuario cambia de vista después de hacer scroll
- **THEN** la vista de destino se muestra desde la parte superior, también al navegar hacia atrás o hacia delante con el navegador

### Requirement: Iconos de navegación identificativos

El sistema SHALL identificar cada vista mediante un icono reconocible en lugar de los números 01, 02 y 03, y SHALL conservar nombres accesibles para las opciones y el control de colapsado.

#### Scenario: Navegar con la barra colapsada

- **WHEN** la barra está colapsada
- **THEN** cada vista, incluida la de hipotecas contratadas, se puede identificar y abrir mediante su icono y su nombre accesible
