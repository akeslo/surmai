package adsb

import (
	"regexp"
	"strings"
)

// icaoOf gives the ICAO code of an airline by its IATA code. Tickets carry the
// IATA code (B6 417), aircraft send the ICAO one (JBU417).
//
// Only airlines that mostly use the flight number in their call sign can be
// found this way; many European ones fly under call signs that say nothing
// about the number. A flight that is not found is shown without a position.
var icaoOf = map[string]string{
	// North America
	"AA": "AAL", "AC": "ACA", "AS": "ASA", "B6": "JBU", "DL": "DAL", "F9": "FFT",
	"F8": "FLE", "G4": "AAY", "HA": "HAL", "MX": "MXY", "NK": "NKS", "PD": "POE",
	"QK": "JZA", "SY": "SCX", "TS": "TSC", "UA": "UAL", "WN": "SWA", "WS": "WJA",
	"XP": "CXP", "9K": "KAP", "3M": "SIL",
	// Regional airlines, for tickets that name them
	"OO": "SKW", "MQ": "ENY", "OH": "JIA", "YX": "RPA", "9E": "EDV", "PT": "PDT", "ZW": "AWI",
	// Latin America and the Caribbean
	"AM": "AMX", "AR": "ARG", "AV": "AVA", "BW": "BWA", "CM": "CMP", "G3": "GLO",
	"JM": "AJM", "JJ": "TAM", "LA": "LAN", "UP": "BHS", "VB": "VIV", "Y4": "VOI", "AD": "AZU",
	// Europe
	"A3": "AEE", "AF": "AFR", "AY": "FIN", "AZ": "ITY", "BA": "BAW", "BT": "BTI",
	"DE": "CFG", "DS": "EZS", "DY": "NOZ", "EC": "EJU", "EI": "EIN", "EW": "EWG",
	"FI": "ICE", "FR": "RYR", "IB": "IBE", "I2": "IBS", "JU": "ASL", "KL": "KLM",
	"KM": "KMM", "LG": "LGL", "LH": "DLH", "LO": "LOT", "LS": "EXS", "LX": "SWR",
	"N0": "NBT", "OA": "OAL", "OK": "CSA", "OS": "AUA", "OU": "CTN", "PC": "PGT",
	"RO": "ROT", "SK": "SAS", "SN": "BEL", "TK": "THY", "TO": "TVF", "TP": "TAP",
	"U2": "EZY", "UX": "AEA", "V7": "VOE", "VS": "VIR", "VY": "VLG", "W4": "WMT",
	"W6": "WZZ", "WF": "WIF", "X3": "TUI",
	// Africa and the Middle East
	"AT": "RAM", "EK": "UAE", "ET": "ETH", "EY": "ETD", "FZ": "FDB", "GF": "GFA",
	"KQ": "KQA", "KU": "KAC", "LY": "ELY", "ME": "MEA", "MS": "MSR", "QR": "QTR",
	"RJ": "RJA", "SA": "SAA", "SV": "SVA", "WY": "OMA",
	// Asia and the Pacific
	"6E": "IGO", "AI": "AIC", "AK": "AXM", "BI": "RBA", "BR": "EVA", "CA": "CCA",
	"CI": "CAL", "CX": "CPA", "CZ": "CSN", "D7": "XAX", "FJ": "FJI", "GA": "GIA",
	"HU": "CHH", "HX": "CRK", "JL": "JAL", "JQ": "JST", "JX": "SJX", "KE": "KAL",
	"MF": "CXA", "MH": "MAS", "MU": "CES", "NH": "ANA", "NZ": "ANZ", "OZ": "AAR",
	"PG": "BKP", "PR": "PAL", "QF": "QFA", "SQ": "SIA", "TG": "THA", "TR": "TGW",
	"UL": "ALK", "UO": "HKE", "VA": "VOZ", "VJ": "VJC", "VN": "HVN", "ZG": "TZP",
}

var (
	iataNumber = regexp.MustCompile(`^([A-Z][A-Z0-9]|[0-9][A-Z])0*([1-9][0-9]{0,3})([A-Z]?)$`)
	icaoNumber = regexp.MustCompile(`^([A-Z]{3})0*([1-9][0-9]{0,3}[A-Z]{0,2})$`)
)

// CallSign gives the call sign a flight number is flown under, or "" when the
// airline is not known. Nothing is looked up for such a flight.
func CallSign(flightNumber string) string {
	number := strings.ToUpper(strings.NewReplacer(" ", "", "-", "").Replace(flightNumber))
	if parts := iataNumber.FindStringSubmatch(number); parts != nil {
		if airline, ok := icaoOf[parts[1]]; ok {
			return airline + parts[2] + parts[3]
		}
	}
	if parts := icaoNumber.FindStringSubmatch(number); parts != nil {
		return parts[1] + parts[2]
	}
	return ""
}
