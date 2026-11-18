// FIC: Empresas de respaldo para el buscador y el modo "Por estrategia" cuando la tabla underlyings de la base está vacía
// (o la base no responde). Es el mismo universo que usa el recomendador del backend (SP500_FALLBACK).
// FIC: Fallback company list (same universe as the backend recommender) when the database has no underlyings.
import type { PerfilEmpresa } from '../types/screener';

const LISTA: [string, string, string][] = [
  ['AAPL', 'Apple', 'Tecnología'], ['MSFT', 'Microsoft', 'Tecnología'], ['GOOGL', 'Alphabet', 'Comunicaciones'],
  ['AMZN', 'Amazon', 'Consumo cíclico'], ['NVDA', 'NVIDIA', 'Tecnología'], ['META', 'Meta Platforms', 'Comunicaciones'],
  ['TSLA', 'Tesla', 'Consumo cíclico'], ['BRK.B', 'Berkshire Hathaway', 'Financiero'], ['JPM', 'JPMorgan Chase', 'Financiero'],
  ['V', 'Visa', 'Financiero'], ['UNH', 'UnitedHealth', 'Salud'], ['XOM', 'Exxon Mobil', 'Energía'],
  ['JNJ', 'Johnson & Johnson', 'Salud'], ['WMT', 'Walmart', 'Consumo básico'], ['MA', 'Mastercard', 'Financiero'],
  ['PG', 'Procter & Gamble', 'Consumo básico'], ['HD', 'Home Depot', 'Consumo cíclico'], ['CVX', 'Chevron', 'Energía'],
  ['LLY', 'Eli Lilly', 'Salud'], ['MRK', 'Merck', 'Salud'], ['ABBV', 'AbbVie', 'Salud'], ['PEP', 'PepsiCo', 'Consumo básico'],
  ['KO', 'Coca-Cola', 'Consumo básico'], ['AVGO', 'Broadcom', 'Tecnología'], ['COST', 'Costco', 'Consumo básico'],
  ['DIS', 'Disney', 'Comunicaciones'], ['WFC', 'Wells Fargo', 'Financiero'], ['MCD', "McDonald's", 'Consumo cíclico'],
  ['CSCO', 'Cisco', 'Tecnología'], ['ADBE', 'Adobe', 'Tecnología'],
];

export const EMPRESAS_RESPALDO: PerfilEmpresa[] = LISTA.map(([ticker, nombre, sector]) => ({ ticker, nombre, sector }));
