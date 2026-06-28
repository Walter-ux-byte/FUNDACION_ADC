import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Put,
  Delete,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  Res,
  UseGuards,
  Headers,
} from '@nestjs/common';
import { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { PersonasService } from './personas.service';
import { Persona } from '../entities/persona.entity';
import { CreateBeneficiarioDto } from './dto/create-beneficiario.dto';
import { RolesGuard } from '../auth/roles.guard';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { validarFechaYAnio } from './personas.validator';
import * as XLSX from 'xlsx';

@Controller('personas')
@UseGuards(RolesGuard)
export class PersonasController {
  constructor(
    private readonly personasService: PersonasService,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  // 1. OBTENER TODAS LAS PERSONAS
  @Get()
  async findAll(): Promise<Persona[]> {
    return this.personasService.findAll(); 
  }

  // 2. CATÁLOGO DE PAÍSES
  @Get('catalogo/paises')
  async getPaises() {
    return this.personasService.listarPaises();
  }

  // EXTRA: Método GET especial para limpiar la tabla directo desde el navegador
  @Get('all/force-clear')
  async forceClear() {
    await this.personasService.removeAll();
    return { message: 'Base de datos limpiada con éxito desde el navegador.' };
  }

  // 3. IMPORTAR EXCEL USANDO MATRIZ PURA (INSTRUCTIVO POR ÍNDICES)
  @Post('import/excel')
  @UseInterceptors(FileInterceptor('file'))
  async importExcel(
    @UploadedFile() file: any,
    @Headers('x-user-name') usuarioNombre = 'Sistema/Importación',
  ): Promise<{ message: string; count: number }> {
    if (!file) {
      throw new BadRequestException('No se recibió ningún archivo');
    }

    try {
      const workbook = XLSX.read(file.buffer, {
        type: 'buffer',
        cellDates: true,
      });

      const sheet = workbook.Sheets[workbook.SheetNames[0]];

      // Leemos como matriz (Array de Arrays) para ignorar problemas de formato en el header
      const matrix = XLSX.utils.sheet_to_json<any[]>(sheet, {
        header: 1, 
        defval: '',
        raw: false,
      });

      // Saltamos las primeras 4 filas (títulos y encabezados), los datos van desde el índice 4
      const dataRows = matrix.slice(4); 

      // Filtramos filas vacías
      const validRows = dataRows.filter(row => row && row.length > 1 && row[1] !== '');

      if (!validRows.length) {
        throw new BadRequestException('No se encontraron filas con datos válidos.');
      }

      const parseDate = (value: any): Date | null => {
        if (!value) return null;
        if (value instanceof Date) return value;
        const date = new Date(value);
        return !isNaN(date.getTime()) ? date : null;
      };

      const parseNumber = (value: any): number | null => {
        if (value === undefined || value === null || value === '') return null;
        const num = Number(value);
        return isNaN(num) ? null : num;
      };

      // Mapeo uno a uno según las columnas reales de tu captura (A=0, B=1, C=2, etc.)
      const personas = validRows.map((row: any[]) => ({
        numero:                       row[0] || null, // Columna A (Ord.)
        nombres:                      row[1] || null, // Columna B (Nombres)
        apellidos:                    row[2] || null, // Columna C (Apellidos)
        codigo:                       row[3] || null, // Columna D (Código)
        sexo:                         row[4] || null, // Columna E (Sexo)
        fecha_ingreso:    parseDate(  row[5]),        // Columna F (Fecha Ingreso)
        edad_al_ingresar: parseNumber(row[6]),        // Columna G (Edad al ingresar)
        cedula:                       row[7] || null, // Columna H (Cédula)
        fecha_nac:        parseDate(  row[8]),        // Columna I (Fecha Nacimiento)
        edad_actual_anios:  parseNumber(row[9]),       // Columna J (Años)
        edad_actual_meses:  parseNumber(row[10]),      // Columna K (Meses)
        edad_actual_dias:   parseNumber(row[11]),      // Columna L (Días)
        ciudad_origen:                row[12] || null, // Columna M (Ciudad)
        direccion:                    row[13] || null, // Columna N (Dirección)
        telefono_contacto:            row[14] || null, // Columna O (Teléfono)
        representante:                row[15] || null, // Columna P (Representante)
        derivado_por:                 row[16] || null, // Columna Q
        modalidad:                    row[17] || null, // Columna R
        fecha_visita_domiciliaria: parseDate(row[18]),
        tipo_problematica:            row[19] || null,
        fecha_reinsercion_derivacion: parseDate(row[20]),
        observaciones:                row[21] || null,
        codigo_pais:                  '+593',
      }));

      for (const persona of personas) {
        validarFechaYAnio(persona);
      }

      const guardados = await this.personasService.createMany(personas as any);

      await this.auditoriaService.registrar(usuarioNombre, 'IMPORTAR_EXCEL', {
        entidad: 'personas',
        operacion: 'IMPORT',
        cantidad: guardados.length,
        ids: guardados.map((g) => g.id),
      });

      return {
        message: 'Datos importados correctamente',
        count: guardados.length,
      };
    } catch (error: any) {
      throw new BadRequestException({
        message: `Error en importación por matriz: ${error.message}`,
        error: 'Estructura Fallida'
      });
    }
  }

  // 4. ELIMINAR TODOS LOS REGISTROS (Para peticiones DELETE desde frontend)
  @Delete('all')
  async removeAll(
    @Headers('x-user-name') usuarioNombre = 'Sistema/Mantenimiento',
  ): Promise<{ message: string }> {
    try {
      await this.personasService.removeAll();

      await this.auditoriaService.registrar(usuarioNombre, 'LIMPIAR_TABLA_PERSONAS', {
        entidad: 'personas',
        operacion: 'DELETE_ALL',
      });

      return { message: 'Todos los registros de personas han sido eliminados correctamente' };
    } catch (error: any) {
      throw new BadRequestException(`No se pudo vaciar la tabla: ${error.message}`);
    }
  }
}