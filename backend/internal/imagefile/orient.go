package imagefile

import (
	"bytes"
	"encoding/binary"
	"image"
)

// JPEGOrientation reads the EXIF Orientation tag of a JPEG, 1 to 8, and
// returns 1 (as stored) for anything else or anything it cannot parse.
// Browsers honour the tag when showing the original, and Go's decoder
// ignores it, so a thumbnail of a phone photo, or a copy of one scaled down
// to be stored, would otherwise come out on its side.
func JPEGOrientation(data []byte) int {
	if !bytes.HasPrefix(data, []byte("\xff\xd8")) {
		return 1
	}
	for pos := 2; pos+4 <= len(data); {
		if data[pos] != 0xff {
			return 1
		}
		marker := data[pos+1]
		length := int(binary.BigEndian.Uint16(data[pos+2:]))
		// Start of scan: past this point there are no more metadata segments.
		if marker == 0xda || length < 2 || pos+2+length > len(data) {
			return 1
		}
		segment := data[pos+4 : pos+2+length]
		if marker == 0xe1 && bytes.HasPrefix(segment, []byte("Exif\x00\x00")) {
			return tiffOrientation(segment[6:])
		}
		pos += 2 + length
	}
	return 1
}

// tiffOrientation finds the Orientation tag in the first IFD of the TIFF
// structure an EXIF segment carries.
func tiffOrientation(tiff []byte) int {
	if len(tiff) < 8 {
		return 1
	}
	var order binary.ByteOrder
	switch string(tiff[:2]) {
	case "II":
		order = binary.LittleEndian
	case "MM":
		order = binary.BigEndian
	default:
		return 1
	}

	ifd := int(order.Uint32(tiff[4:]))
	if ifd < 8 || ifd+2 > len(tiff) {
		return 1
	}
	count := int(order.Uint16(tiff[ifd:]))
	for i := range count {
		entry := ifd + 2 + i*12
		if entry+12 > len(tiff) {
			return 1
		}
		const orientationTag, shortType = 0x0112, 3
		if order.Uint16(tiff[entry:]) == orientationTag && order.Uint16(tiff[entry+2:]) == shortType {
			value := int(order.Uint16(tiff[entry+8:]))
			if value < 1 || value > 8 {
				return 1
			}
			return value
		}
	}
	return 1
}

// Orient applies an EXIF orientation to img, returning it as it is meant to
// be seen.
func Orient(img *image.RGBA, orientation int) *image.RGBA {
	if orientation <= 1 || orientation > 8 {
		return img
	}
	width, height := img.Bounds().Dx(), img.Bounds().Dy()

	// Orientations 5 to 8 turn the image a quarter, swapping its sides.
	outWidth, outHeight := width, height
	if orientation >= 5 {
		outWidth, outHeight = height, width
	}
	out := image.NewRGBA(image.Rect(0, 0, outWidth, outHeight))

	for y := range outHeight {
		for x := range outWidth {
			var sx, sy int
			switch orientation {
			case 2: // mirrored
				sx, sy = width-1-x, y
			case 3: // upside down
				sx, sy = width-1-x, height-1-y
			case 4: // mirrored upside down
				sx, sy = x, height-1-y
			case 5: // mirrored and turned
				sx, sy = y, x
			case 6: // turned a quarter clockwise to be upright
				sx, sy = y, height-1-x
			case 7: // mirrored and turned the other way
				sx, sy = width-1-y, height-1-x
			case 8: // turned a quarter anticlockwise to be upright
				sx, sy = width-1-y, x
			}
			out.SetRGBA(x, y, img.RGBAAt(sx, sy))
		}
	}
	return out
}
