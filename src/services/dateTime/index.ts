import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';

dayjs.extend(customParseFormat);

// extend dayjs with utc plugin
dayjs.extend(utc);
dayjs.extend(timezone);

export const INDIAN_TIMEZONE = 'Asia/Kolkata';
export class DateTimeService {
  private readonly acceptedFormats: string[] = [
    'DD/MMM/YYYY', // 27/Aug/2024
    'DD-MMM-YYYY', // 27-Aug-2024
    'DD-MMM-YY', // 27-Aug-24
    'DD/MMM/YY', // 27/Aug/24
    'DD/MM/YYYY', // 27/08/2024
    'DD-MM-YYYY', // 27-08-2024
    'DD-MM-YY', // 27-08-24
    'DD/MM/YY', // 27/08/24
  ];

  formatToDesiredDate(dateString: string): string {
    let parsedDate: dayjs.Dayjs | null = null;

    for (const fmt of this.acceptedFormats) {
      const d = dayjs(dateString, fmt, true); // strict parsing
      if (d.isValid()) {
        parsedDate = d;
        break;
      }
    }

    if (parsedDate) {
      return parsedDate.format('DD/MM/YYYY');
    }

    // fallback: return original if nothing matched
    return dateString;
  }

  getAcceptedFormats(): string[] {
    return this.acceptedFormats;
  }
  isBefore(startDate: string, endDate: string): boolean {
    return !dayjs(startDate).isBefore(dayjs(endDate));
  }

  getDateWithStartTime(date: Date): Date {
    return dayjs(date).startOf('day').toDate();
  }

  getDateFromIsoString(date: string): Date {
    return dayjs(date).toDate();
  }

  getCurrentDate(): Date {
    return dayjs().toDate();
  }

  getDateWithHoursAdded(date: Date, hours: number): Date {
    return dayjs(date).add(hours, 'hour').toDate();
  }
  getIsoStringFromDate(date: Date): string {
    return dayjs(date).tz(INDIAN_TIMEZONE).toISOString();
  }

  convertDateStringToUTC(date: string): Date {
    return dayjs(date).utc().toDate();
  }
  getFormattedDate(dateStr: string): Date {
    return dayjs(dateStr, 'DD/MM/YYYY').toDate();
  }

  formatDateToString(date: Date): string {
    return dayjs(date).format('DD/MM/YYYY');
  }
}
