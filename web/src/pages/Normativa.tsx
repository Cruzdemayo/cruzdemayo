const PUBLIC_SITE = '/interprogrest';

const NORMAS: [string, string, string][] = [
  ['Ley N° 27181', 'Ley General de Transporte y Transito Terrestre', 'Ley marco: competencias del MTC, SUTRAN y gobiernos regionales; acceso al servicio; derechos de los usuarios; regimen de infracciones y sanciones.'],
  ['D.S. N° 017-2009-MTC', 'Reglamento Nacional de Administracion de Transporte (RNAT) y modificatorias', 'Habilitacion de empresas y vehiculos, permisos de ruta, obligaciones del transportista y la tripulacion, hoja de ruta, manifiesto de usuarios, GPS, derechos y deberes del pasajero y Tabla de Infracciones y Sanciones (Anexo 2).'],
  ['D.S. N° 016-2009-MTC', 'Reglamento Nacional de Transito (Codigo de Transito) y modificatorias', 'Limites maximos de velocidad, cinturon de seguridad, condiciones de seguridad del vehiculo y sanciones de transito.'],
  ['D.S. N° 025-2014-MTC y ampliaciones', 'Hoja de Ruta Electronica (HRE)', 'HRE obligatoria en el servicio publico de personas de ambito nacional desde el 1 de mayo de 2015. El MTC entrega los accesos para emitirla.'],
  ['D.S. N° 018-2014-MTC y RNAT art. 82', 'Manifiesto de usuarios electronico', 'Manifiesto electronico obligatorio en el servicio publico de personas de ambito nacional: datos de los pasajeros antes del viaje, impresion y porte por el conductor.'],
  ['RNAT arts. 20, 21 y 41; resoluciones directorales DGTT/MTC', 'Sistema de control y monitoreo inalambrico (GPS)', 'GPS certificado, operativo y sin manipulacion, que transmite de forma permanente ubicacion y velocidad (en km/h) a la autoridad de fiscalizacion.'],
  ['D.S. N° 025-2021-MTC', 'Limites de velocidad urbana', 'Calles y jirones 30 km/h; avenidas 50 km/h; vias expresas 80 km/h; zonas escolares y de hospital 30 km/h.'],
  ['D.S. N° 011-2026-MTC', 'Tolerancia de medicion por GPS (actualizacion 2026)', 'Si el exceso de velocidad se determina solo con sistemas de monitoreo inalambrico por geolocalizacion, se aplica un margen de tolerancia de 10 km/h sobre la velocidad maxima permitida (RNTT art. 168-A.2).'],
  ['Ley N° 29571', 'Codigo de Proteccion y Defensa del Consumidor', 'Derechos del pasajero como consumidor, trato directo, Libro de Reclamaciones y atencion de quejas y reclamos. Autoridad: Indecopi.'],
];

const OBLIGACIONES: [string, string][] = [
  ['Habilitacion vigente', 'Autorizacion o permiso del MTC para prestar el servicio publico regular de personas en el ambito nacional, con la ruta autorizada y la habilitacion vehicular vigente de cada bus.'],
  ['Bus seguro y en regla', 'Certificado de Inspeccion Tecnica Vehicular (ITV) vigente y aprobado, SOAT vigente (o CAT cuando corresponda) y condiciones de seguridad operativas: frenos, luces, neumaticos, espejos, limpiaparabrisas, extintor, triangulos y cinturones.'],
  ['GPS operativo', 'Sistema de control y monitoreo inalambrico certificado que transmite en forma permanente ubicacion y velocidad a la autoridad, sin manipulacion ni modificacion.'],
  ['Hoja de ruta y manifiesto', 'Emitir la HRE y el manifiesto de usuarios electronico antes de iniciar cada servicio. El conductor debe portar ambos documentos durante todo el viaje.'],
  ['Tripulacion habilitada', 'Conductores con licencia vigente de la clase y categoria del vehiculo, inscritos en la nomina de la empresa, con record de conductor y capacitaciones vigentes.'],
  ['Embarque en lugares autorizados', 'Solo se permite embarcar y desembarcar pasajeros en terminales terrestres autorizados o en paraderos de ruta. No se recogen pasajeros en la via fuera de esos puntos.'],
  ['Informacion al pasajero', 'Antes de iniciar el servicio, la tripulacion informa modalidad del servicio, destino final, escalas comerciales, medidas de seguridad y uso obligatorio del cinturon.'],
  ['Atencion y reclamos', 'Entregar comprobante de pago por el pasaje, tener el Libro de Reclamaciones a disposicion y atender quejas y reclamos conforme al Codigo de Proteccion y Defensa del Consumidor.'],
  ['Registro de incidencias', 'Permitir que el pasajero deje constancia en la hoja de ruta de cualquier ocurrencia u observacion sobre el servicio o la conducta de la tripulacion.'],
];

const DERECHOS = [
  'Ser transportado en vehiculos habilitados, con inspeccion tecnica vehicular aprobada y SOAT o CAT vigente.',
  'Exigir que el embarque y el desembarque se realicen en terminales autorizados o paraderos de ruta.',
  'Exigir que la empresa actue con diligencia para evitar el transporte de drogas, armas, materiales inflamables, explosivos u otras sustancias peligrosas.',
  'Dejar constancia en la hoja de ruta de cualquier ocurrencia, evento u observacion sobre el servicio o la conducta de la tripulacion.',
  'Exigir un comprobante de pago por el valor del pasaje.',
  'Exigir que no se expendan boletos a menores de edad que no presenten DNI o partida de nacimiento, ni la autorizacion de viaje cuando corresponda.',
  'Presentar quejas, reclamos o denuncias ante la empresa, la SUTRAN, el MTC o Indecopi y ser atendido en el Libro de Reclamaciones.',
];

const DEBERES = [
  'Portar el comprobante de pago durante todo el trayecto y presentarlo si la autoridad lo solicita.',
  'Presentar DNI, pasaporte o carne de extranjeria para el registro en el manifiesto de usuarios. Los menores presentan documento de identidad o partida de nacimiento; si viajan solos, la autorizacion de viaje.',
  'Indicar el origen y destino del viaje y registrar el embarque en terminales o paraderos de ruta.',
  'Respetar las instrucciones de la tripulacion, las medidas de seguridad y el uso del cinturon de seguridad.',
  'No distraer al conductor ni realizar actos que pongan en riesgo la seguridad del vehiculo o de los demas pasajeros.',
  'Pagar la tarifa autorizada y cuidar el vehiculo y sus instalaciones.',
  'Denunciar ante la SUTRAN la conduccion temeraria, el exceso de velocidad o el incumplimiento de las normas de transporte.',
];

const CHECKLIST: [string, string[]][] = [
  ['Antes de la salida', [
    'Ruta y terminal de origen/destino autorizados y vigentes.',
    'Bus habilitado, ITV aprobada y SOAT vigente.',
    'GPS operativo y transmitiendo a la SUTRAN.',
    'Conductores con licencia vigente y turnos conformes (5 h dia / 4 h noche / 10 h al dia; tercer conductor si la ruta supera 20 h).',
    'HRE emitida y manifiesto electronico con datos y DNI de todos los pasajeros, incluidos menores y autorizaciones.',
    'Bus sin exceso de aforo y con cinturones, extintor, botiquin y elementos de seguridad.',
  ]],
  ['Durante el viaje', [
    'Velocidad maxima 90 km/h en carretera y limites urbanos vigentes.',
    'Cinturon de seguridad para todos y dispositivo de velocidad visible encendido.',
    'Embarque y desembarque solo en terminales y paraderos autorizados.',
    'Registrar en la HRE las incidencias que reporten los pasajeros.',
    'Cambios de conductor y descansos segun la programacion.',
  ]],
  ['Despues del viaje', [
    'Cerrar la HRE con la hora de fin del servicio.',
    'Conciliar el manifiesto con los boletos vendidos y los pasajeros transportados.',
    'Registrar quejas, reclamos o incidentes para su atencion y respuesta.',
    'Reportar a mantenimiento y al centro de control cualquier falla del bus o del GPS.',
    'Archivar los documentos del viaje para futuras fiscalizaciones.',
  ]],
];

const ENLACES: [string, string][] = [
  ['D.S. N° 017-2009-MTC - Reglamento Nacional de Administracion de Transporte', 'https://www.gob.pe/institucion/mtc/normas-legales/9895-017-2009-mtc'],
  ['D.S. N° 016-2009-MTC - Reglamento Nacional de Transito', 'https://www.gob.pe/institucion/mtc/normas-legales/9897-016-2009-mtc'],
  ['Ley N° 27181 - Ley General de Transporte y Transito Terrestre', 'https://gob.pe/institucion/congreso-de-la-republica/normas-legales/9868-27181'],
  ['MTC - Hoja de Ruta Electronica (normas y documentos)', 'https://www.gob.pe/institucion/mtc/informes-publicaciones/1928079-hoja-de-ruta-electronica'],
  ['MTC - Portal de Hoja de Ruta Electronica', 'https://portal.mtc.gob.pe/transportes/terrestre/hoja_rutas.html'],
  ['MTC - Normas legales', 'https://www.gob.pe/institucion/mtc/normas-legales'],
  ['SUTRAN - Normas legales', 'https://www.gob.pe/institucion/sutran/normas-legales'],
  ['SUTRAN - Tipos de infracciones de transporte', 'https://www.gob.pe/11701-conocer-los-tipos-de-infracciones-de-transporte-de-la-sutran'],
  ['SUTRAN - Consultar si el bus y el conductor tienen sus papeles en regla', 'https://www.gob.pe/11146-consultar-que-el-bus-y-conductor-tengan-sus-papeles-en-regla'],
  ['SUTRAN - Principales sanciones que aplica', 'https://www.gob.pe/11713-principales-sanciones-que-aplica-la-sutran'],
  ['SUTRAN - Libro de Reclamaciones', 'https://www.sutran.gob.pe/libro-de-reclamaciones/'],
  ['Indecopi - Presenta tu reclamo', 'https://consumidor.gob.pe/presenta-tu-reclamo/'],
];

export default function Normativa() {
  return (
    <>
      <h2>Normativa SUTRAN y MTC</h2>

      <div className="card">
        <div className="flex" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
          <div style={{ flex: '1 1 420px' }}>
            <span className="badge info">MARCO LEGAL · TRANSPORTE INTERPROVINCIAL DE PASAJEROS</span>
            <h3 style={{ margin: '10px 0 6px', fontSize: 19, color: 'var(--navy)' }}>Documentacion oficial para la operacion de buses interprovinciales</h3>
            <p className="muted" style={{ margin: 0 }}>
              Guia de consulta para el administrador, la tripulacion y el personal de Cruz de Mayo: habilitacion, seguridad, documentos de viaje, velocidad, descanso de conductores,
              derechos del pasajero y fiscalizacion. Revision: diciembre de 2026.
            </p>
            <div className="flex" style={{ marginTop: 12 }}>
              <a className="btn" href={`${PUBLIC_SITE}/normativa.html`} target="_blank" rel="noreferrer">Abrir normativa completa ↗</a>
              <a className="btn secondary" href={`${PUBLIC_SITE}/#normativa`} target="_blank" rel="noreferrer">Ver bloque en la web publica ↗</a>
            </div>
          </div>
          <div className="doc-logos">
            <img src={`${PUBLIC_SITE}/assets/regulator/mtc.png`} alt="Ministerio de Transportes y Comunicaciones del Peru - MTC" />
            <img src={`${PUBLIC_SITE}/assets/regulator/sutran.png`} alt="SUTRAN - Superintendencia de Transporte Terrestre de Personas, Carga y Mercancias" />
          </div>
        </div>
        <div className="error" style={{ marginTop: 14, marginBottom: 0, background: '#fff7e6', color: '#5c4a22', borderColor: '#f0d9a6' }}>
          <b>Aviso importante.</b> Este resumen es informativo y no reemplaza las normas oficiales ni una asesoria legal. Verifica siempre el texto vigente en el MTC, la SUTRAN y el Diario Oficial El Peruano.
          Los logotipos del MTC y de la SUTRAN se muestran solo para identificar a las autoridades del sector.
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>1. Marco legal principal</h3>
        <table>
          <thead><tr><th>Norma</th><th>Materia</th><th>Que regula para el bus interprovincial</th></tr></thead>
          <tbody>
            {NORMAS.map(([norma, materia, detalle]) => (
              <tr key={norma}>
                <td style={{ minWidth: 190 }}><b>{norma}</b><div className="muted">{materia}</div></td>
                <td>{detalle}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>2. Obligaciones de la empresa de transporte</h3>
        <div className="doc-grid">
          {OBLIGACIONES.map(([title, text]) => (
            <article className="doc-card" key={title}>
              <h4>{title}</h4>
              <p className="muted" style={{ margin: 0 }}>{text}</p>
            </article>
          ))}
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>3. Conductores, jornada y velocidad</h3>
        <div className="split">
          <article className="doc-card">
            <h4>Jornada de conduccion</h4>
            <ul>
              <li><b>Conduccion diurna (06:00 a 21:59):</b> maximo 5 horas continuas de manejo.</li>
              <li><b>Conduccion nocturna (22:00 a 05:59):</b> maximo 4 horas continuas de manejo.</li>
              <li><b>Jornada maxima diaria:</b> acumulada no mayor a 10 horas en un periodo de 24 horas.</li>
              <li><b>Tercer conductor:</b> obligatorio cuando la ruta supera las 20 horas de conduccion. El MTC permite registrarlo en la HRE y gestionar sus turnos dentro de la jornada y descanso.</li>
              <li>Los turnos y cambios de conductor se registran en la hoja de ruta.</li>
            </ul>
          </article>
          <article className="doc-card">
            <h4>Velocidad y seguridad al volante</h4>
            <ul>
              <li><b>Carretera:</b> maximo <b>90 km/h</b> para vehiculos del servicio publico de transporte de pasajeros (RNTT art. 162).</li>
              <li><b>Zona urbana:</b> calles y jirones 30 km/h; avenidas 50 km/h; vias expresas 80 km/h; zonas escolares y de hospital 30 km/h.</li>
              <li><b>GPS:</b> la velocidad transmitida se expresa en km/h y la SUTRAN fiscaliza el exceso con tolerancia de 10 km/h cuando la medicion es solo por geolocalizacion.</li>
              <li>El bus debe tener un dispositivo visible para los pasajeros que informe la velocidad del velocimetro.</li>
              <li>Conductor y pasajeros deben usar el cinturon de seguridad durante todo el trayecto.</li>
              <li>No conducir bajo los efectos del alcohol, drogas o medicamentos que afecten la conduccion, ni con fatiga o sin haber cumplido el descanso.</li>
            </ul>
          </article>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>4. Derechos y deberes del pasajero</h3>
        <div className="split">
          <article className="doc-card">
            <h4>Derechos (RNAT art. 76)</h4>
            <ol>{DERECHOS.map((t) => <li key={t}>{t}</li>)}</ol>
          </article>
          <article className="doc-card">
            <h4>Deberes</h4>
            <ol>{DEBERES.map((t) => <li key={t}>{t}</li>)}</ol>
          </article>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>5. GPS, hoja de ruta, manifiesto y fiscalizacion</h3>
        <div className="doc-grid">
          <article className="doc-card">
            <h4>Documentos de porte obligatorio</h4>
            <ul>
              <li>Habilitacion del MTC para prestar el servicio de transporte de personas.</li>
              <li>SOAT vigente y certificado de Inspeccion Tecnica Vehicular (ITV) vigente.</li>
              <li>Hoja de Ruta Electronica (o manual en la excepcion regulada) y manifiesto de usuarios.</li>
              <li>Licencia de conducir vigente y de la clase y categoria del vehiculo.</li>
              <li>Comprobante de pago del pasaje en poder del usuario.</li>
            </ul>
          </article>
          <article className="doc-card">
            <h4>Hoja de Ruta Electronica (HRE)</h4>
            <ul>
              <li>Obligatoria desde el 1 de mayo de 2015 en el servicio publico de personas de ambito nacional.</li>
              <li>Registra hora de inicio y fin del servicio, placa, ruta, programacion de conduccion, conductores y cambios de turno, tripulacion, terminales de origen y destino, escalas comerciales y numero del sistema de comunicacion del vehiculo.</li>
              <li>El conductor debe portarla durante todo el servicio. Tambien se anotan las incidencias que los pasajeros reporten.</li>
              <li>Excepcionalmente se admite la hoja de ruta manual si no hay acceso al sistema por causa no imputable a la empresa; se acredita ante la SUTRAN dentro de 2 dias habiles.</li>
            </ul>
          </article>
          <article className="doc-card">
            <h4>Manifiesto de usuarios electronico</h4>
            <ul>
              <li>Obligatorio en el servicio publico de personas de ambito nacional (RNAT art. 82).</li>
              <li>Antes de iniciar el viaje debe consignar: nombres, apellidos y edad de los pasajeros; DNI, pasaporte o carne de extranjeria; origen y destino; placa; conductor(es) y licencia; numero de manifiesto.</li>
              <li>En menores de edad: nombre de la persona con quien viaja, relacion de parentesco y referencia del documento que autoriza el viaje si viaja solo.</li>
              <li>Se imprime y se entrega al conductor para que lo porte durante el servicio. Los pasajeros que embarquen en estaciones de ruta se anotan en forma manual y la oficina los registra en el sistema.</li>
            </ul>
          </article>
          <article className="doc-card">
            <h4>Fiscalizacion, medidas preventivas y sanciones</h4>
            <ul>
              <li>La SUTRAN fiscaliza y sanciona el transporte terrestre de personas, carga y mercancias en el ambito nacional e internacional.</li>
              <li>Las infracciones del RNAT se califican como leves, graves o muy graves y se sancionan conforme a la Tabla de Infracciones y Sanciones (Anexo 2).</li>
              <li>Consecuencias posibles: multas, suspension de la habilitacion vehicular (por ejemplo, 90 dias en infracciones graves) y cancelacion de la habilitacion en infracciones muy graves.</li>
              <li>Medidas preventivas: interrupcion del viaje, remocion e internamiento del vehiculo, y otras segun el caso.</li>
              <li>Las multas y sanciones de transito se rigen por el Reglamento Nacional de Transito y sus normas complementarias.</li>
            </ul>
          </article>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>6. Lista de verificacion operativa</h3>
        <div className="doc-grid">
          {CHECKLIST.map(([title, items]) => (
            <article className="doc-card" key={title}>
              <h4>{title}</h4>
              <ul>{items.map((t) => <li key={t}>{t}</li>)}</ul>
            </article>
          ))}
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>7. Canales oficiales y denuncias</h3>
        <div className="doc-grid">
          <article className="doc-card">
            <h4>MTC</h4>
            <p className="muted" style={{ margin: '0 0 6px' }}>Otorga habilitaciones, permisos de ruta y accesos a la HRE y al manifiesto electronico.</p>
            <a className="doc-link" href="https://www.gob.pe/mtc" target="_blank" rel="noreferrer">www.gob.pe/mtc ↗</a>
          </article>
          <article className="doc-card">
            <h4>SUTRAN</h4>
            <p className="muted" style={{ margin: '0 0 6px' }}>Fiscaliza y sanciona el transporte terrestre y atiende denuncias de los usuarios.</p>
            <div>Fiscafono (WhatsApp): <b>999 382 606</b> para reportar excesos de velocidad u otras infracciones durante el viaje.</div>
            <div><a className="doc-link" href="https://www.gob.pe/sutran" target="_blank" rel="noreferrer">www.gob.pe/sutran ↗</a></div>
            <div><a className="doc-link" href="https://www.sutran.gob.pe/libro-de-reclamaciones/" target="_blank" rel="noreferrer">Libro de Reclamaciones SUTRAN ↗</a></div>
          </article>
          <article className="doc-card">
            <h4>Indecopi</h4>
            <p className="muted" style={{ margin: '0 0 6px' }}>Protege los derechos del consumidor y atiende reclamos por el servicio contratado.</p>
            <a className="doc-link" href="https://consumidor.gob.pe/presenta-tu-reclamo/" target="_blank" rel="noreferrer">Presenta tu reclamo ↗</a>
          </article>
          <article className="doc-card">
            <h4>Cruz de Mayo · Atencion al pasajero</h4>
            <p className="muted" style={{ margin: '0 0 6px' }}>Libro de Reclamaciones y reporte de incidentes en la web publica. Telefono y WhatsApp: 950 838 517.</p>
            <a className="doc-link" href={`${PUBLIC_SITE}/#agencias`} target="_blank" rel="noreferrer">Canales de atencion ↗</a>
          </article>
        </div>
        <h4 style={{ margin: '16px 0 6px', color: 'var(--navy)' }}>Normas y consultas oficiales</h4>
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {ENLACES.map(([label, url]) => (
            <li key={url} style={{ marginBottom: 4 }}>
              <a className="doc-link" href={url} target="_blank" rel="noreferrer">{label} ↗</a>
            </li>
          ))}
        </ul>
      </div>

      <div className="card">
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>
          Documento informativo de <b>EMPRESA DE TRANSPORTE Y SERVICIOS CRUZ DE MAYO S.A.C.</b> (RUC 20516884577). Revision: diciembre de 2026. Las normas citadas pueden ser modificadas por el MTC,
          la SUTRAN o el Poder Ejecutivo; prevalece el texto oficial publicado en el Diario Oficial El Peruano. Los logotipos institucionales del MTC y de la SUTRAN pertenecen a sus titulares y se usan
          solo como referencia de las autoridades del sector.
        </p>
      </div>
    </>
  );
}
